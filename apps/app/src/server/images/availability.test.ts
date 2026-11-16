import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Context, Model, Models } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';

import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';

import { gateImageTool, hasImageLogin } from './availability';

const login = (providerId: string, type: 'oauth' | 'api_key' = 'oauth') => ({ providerId, type });

test('only the logins that can make images count, and an unreadable store counts as none', async () => {
  const listing = (...logins: ReturnType<typeof login>[]) => ({
    list: () => Promise.resolve(logins),
  });

  expect(await hasImageLogin(listing(login('codex-images')))).toBe(true);
  expect(await hasImageLogin(listing(login('openai-codex')))).toBe(true);
  expect(await hasImageLogin(listing(login('openai')))).toBe(false);
  expect(await hasImageLogin(listing(login('anthropic')))).toBe(false);
  expect(await hasImageLogin(listing(login('codex-images', 'api_key')))).toBe(false);
  expect(await hasImageLogin(listing())).toBe(false);
  expect(await hasImageLogin({ list: () => Promise.reject(new Error('unreadable')) })).toBe(false);
});

// Pi Durable declares tools in system messages, not in the request's own list.
const declaredTools = ({ messages }: Context) =>
  messages.flatMap((message) =>
    message.role === 'system' ? (message.toolsAdded ?? []).map(({ name }) => name) : [],
  );

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

test('a real conversation is only offered the tool once this machine has an image sign-in', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-image-gate-'));
  // Pi's folder is one this test makes, since a sign-in is written there: Pi reads the variable on
  // every call.
  const agentDir = join(root, 'agent');
  const previous = process.env.PI_CODING_AGENT_DIR;

  await mkdir(agentDir);
  process.env.PI_CODING_AGENT_DIR = agentDir;
  cleanup.push(async () => {
    if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = previous;
  });

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const { faux, options } = createFixtureModels();
  const offers: string[][] = [];

  // Each message has the agent search for the image tool, which waits to be asked for, then stop.
  faux.setResponses(
    Array.from({ length: 8 }, () => (context: Context) => {
      const declared = declaredTools(context);
      const last = context.messages.findLast((message) => message.role !== 'system');

      // Titling a chat is a request of its own, with no tools.
      if (declared.length) offers.push(declared);

      return declared.length && last?.role === 'user'
        ? fauxAssistantMessage(fauxToolCall('tool_search', { query: 'generate image' }), {
            stopReason: 'toolUse',
          })
        : fauxAssistantMessage('Done.');
    }),
  );

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  const owner = { id: 'owner', username: 'owner', name: 'Owner' };
  const chat = await app.chats.createChat({ content: 'First', mode: 'folder' }, owner);

  // Loaded without a sign-in, it still isn't offered.
  await settleChat(app, chat.key);
  expect(offers).toHaveLength(2);
  expect(offers[0]).not.toContain('generate_image');
  expect(offers[0]).toContain('bash');
  expect(offers[1]).toContain('tool_search');
  expect(offers[1]).not.toContain('generate_image');

  await writeFile(
    join(agentDir, 'auth.json'),
    JSON.stringify({ 'codex-images': { type: 'oauth', access: 'a', refresh: 'r', expires: 0 } }),
  );

  await app.conversations.message(chat.key, 'Second', 'followUp', 'request-2');
  await settleChat(app, chat.key);
  expect(offers).toHaveLength(4);
  expect(offers[2]).toContain('generate_image');
});

const tool = (name: string) => ({ name, description: name, parameters: {} });

const offered = async (signedIn: () => Promise<boolean>, names: string[]) => {
  const seen: (string[] | undefined)[] = [];

  const models = {
    other: 'kept',
    streamSimple: (_model: unknown, request: Context) => {
      seen.push(declaredTools(request));

      return { result: () => Promise.resolve({}), async *[Symbol.asyncIterator]() {} };
    },
  } as unknown as Models;

  const gated = gateImageTool(models, signedIn);

  const request = {
    messages: [{ role: 'system', content: 'Prompt', toolsAdded: names.map(tool), timestamp: 0 }],
  } as unknown as Context;

  const stream = gated.streamSimple(
    { id: 'm', api: 'a', provider: 'p' } as unknown as Model<never>,
    request,
  );

  await stream.result().catch(() => {});

  expect((gated as unknown as { other: string }).other).toBe('kept');

  return seen[0];
};

test('offers the image tool only while signed in, and leaves every other tool alone', async () => {
  const names = ['read', 'generate_image', 'bash'];

  expect(await offered(() => Promise.resolve(true), names)).toEqual(names);
  expect(await offered(() => Promise.resolve(false), names)).toEqual(['read', 'bash']);

  expect(await offered(() => Promise.reject(new Error('should not be asked')), ['read'])).toEqual([
    'read',
  ]);
});

test('image gating covers direct and transcript declarations without changing the caller request', async () => {
  const declarations = ['read', 'generate_image'].map(tool);

  const request: Context = {
    tools: declarations,
    messages: [{ role: 'system', content: 'Prompt', toolsAdded: declarations, timestamp: 0 }],
  };

  let received: Context | undefined;

  const models = {
    streamSimple: (_model: unknown, input: Context) => {
      received = input;

      return { result: () => Promise.resolve({}), async *[Symbol.asyncIterator]() {} };
    },
  } as unknown as Models;

  const gated = gateImageTool(models, () => Promise.resolve(false));

  await gated
    .streamSimple({ id: 'm', api: 'a', provider: 'p' } as unknown as Model<never>, request)
    .result();

  expect(received?.tools?.map(({ name }) => name)).toEqual(['read']);
  expect(declaredTools(received!)).toEqual(['read']);
  expect(request.tools?.map(({ name }) => name)).toEqual(['read', 'generate_image']);
  expect(declaredTools(request)).toEqual(['read', 'generate_image']);
});
