import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Context, Model, Models } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';

import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { ownPiDirectory } from '~/server/setup/pi-directory.fixture';

import { gateImageTool, hasImageLogin } from './availability';

const piDirectory = ownPiDirectory();
const authFile = join(piDirectory, 'auth.json');

const oauth = { type: 'oauth', access: 'a', refresh: 'r', expires: 0 };

const signIn = (logins: Record<string, object>) => writeFile(authFile, JSON.stringify(logins));

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();

  await rm(authFile, { force: true });
});

test('only the logins that can make images count, and an unreadable store counts as none', async () => {
  expect(await hasImageLogin()).toBe(false);

  await signIn({
    'openai-codex': oauth,
    openai: { type: 'api_key', key: 'k' },
    anthropic: oauth,
    'codex-images': { type: 'api_key', key: 'k' },
  });
  expect(await hasImageLogin()).toBe(false);

  await signIn({ 'codex-images': oauth });
  expect(await hasImageLogin()).toBe(true);

  await writeFile(authFile, 'not json');
  expect(await hasImageLogin()).toBe(false);
});

// Pi Durable declares tools in system messages, not in the request's own list.
const declaredTools = ({ messages }: Context) =>
  messages.flatMap((message) =>
    message.role === 'system' ? (message.toolsAdded ?? []).map(({ name }) => name) : [],
  );

test('a real conversation is only offered the tool once this machine has an image sign-in', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-image-gate-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const { faux, options } = createFixtureModels();
  const offers: string[][] = [];

  faux.setResponses(
    Array.from({ length: 8 }, () => (context: Context) => {
      const declared = declaredTools(context);
      const last = context.messages.findLast((message) => message.role !== 'system');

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

  await settleChat(app, chat.key);
  expect(offers).toHaveLength(2);
  expect(offers[0]).not.toContain('generate_image');
  expect(offers[0]).toContain('bash');
  expect(offers[1]).toContain('tool_search');
  expect(offers[1]).not.toContain('generate_image');

  await signIn({ 'codex-images': oauth });

  await app.conversations.message(chat.key, 'Second', 'followUp', 'request-2');
  await settleChat(app, chat.key);
  expect(offers).toHaveLength(4);
  expect(offers[2]).not.toContain('generate_image');
  expect(offers[3]).toContain('generate_image');
});

const tool = (name: string) => ({ name, description: name, parameters: {} });

const offered = async (names: string[]) => {
  const seen: (string[] | undefined)[] = [];

  const models = {
    other: 'kept',
    streamSimple: (_model: unknown, request: Context) => {
      seen.push(declaredTools(request));

      return { result: () => Promise.resolve({}), async *[Symbol.asyncIterator]() {} };
    },
  } as unknown as Models;

  const gated = gateImageTool(models);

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

  expect(await offered(names)).toEqual(['read', 'bash']);
  expect(await offered(['read'])).toEqual(['read']);

  await signIn({ 'codex-images': oauth });
  expect(await offered(names)).toEqual(names);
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

  const gated = gateImageTool(models);

  await gated
    .streamSimple({ id: 'm', api: 'a', provider: 'p' } as unknown as Model<never>, request)
    .result();

  expect(received?.tools?.map(({ name }) => name)).toEqual(['read']);
  expect(declaredTools(received!)).toEqual(['read']);
  expect(request.tools?.map(({ name }) => name)).toEqual(['read', 'generate_image']);
  expect(declaredTools(request)).toEqual(['read', 'generate_image']);
});
