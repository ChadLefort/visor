import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { AgentDoc, MemoryStorage } from '@earendil-works/pi-durable';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createFakeTurn } from '@visor/antigravity/fake-turn';
import type { TurnParts } from '@visor/antigravity/turn-tool';
import { PermissionRequestSchema } from '@visor/shared/agent-access';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod';

import { fitAntigravityChats } from '@/server/antigravity/prepare';
import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { categoryOf } from '@/server/push/apns-alerts';
import { openApplication } from '@/server/runtime/application';
import { seedProjects } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createMemorySettings } from '@/server/settings/settings.fixture';
import { BoardDoc } from '@/server/workflow/documents';

import { createApiHandler } from '../api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
});

// A chat on an Antigravity model whose server is the fake one, which asks before it runs a command.
const start = async (ready: TurnParts['ready'] = async () => undefined, ask = true) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-antigravity-'));
  const config = loadConfig({});
  const fixture = await createAuthFixture(config.origin);
  const { parts, log, relay } = createFakeTurn({ folder, ready, ask });
  const faux = fauxProvider({ provider: 'antigravity', models: [{ id: 'gemini-fake' }] });
  const models = createModels();

  models.setProvider({ ...faux.provider, stream: relay as never, streamSimple: relay as never });

  const app = await openApplication({
    config,
    settings: createMemorySettings(config),
    secrets: createMemorySecretRows(),
    storage: new MemoryStorage(),
    modelOptions: {
      createRuntime: async () =>
        Object.assign(models, { registerNativeProvider: models.setProvider.bind(models) }),
      readGlobalSettings: () => ({ defaultProvider: 'antigravity', defaultModel: 'gemini-fake' }),
    },
    owner: fixture.owner,
    turnParts: parts,
  });

  const api = createApiHandler(app, config, fixture.auth);

  cleanups.push(async () => {
    await api.close();
    await app.close();
    await fixture.close();
    await rm(folder, { recursive: true, force: true });
  });

  await seedProjects(app, [dirname(fixture.database)]);

  const request = (path: string, init: RequestInit = {}, address?: string) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        ...init,
        headers: { host: new URL(config.origin).host, origin: config.origin, ...init.headers },
      }),
      address,
    );

  return { app, request, log, fixture };
};

const sessionNew = async (log: string) => {
  const lines = (await readFile(log, 'utf8')).split('\n').filter(Boolean);

  return lines
    .map((line) => JSON.parse(line) as { method?: string; params?: { mcpServers?: unknown[] } })
    .find(({ method }) => method === 'session/new')?.params;
};

it("runs a chat's message as Antigravity's turn, asks the owner before it goes on, and shows what it did", async () => {
  const { app, request, log, fixture } = await start();

  const chat = await app.chats.createChat(
    { content: 'List the files', mode: 'folder' },
    fixture.owner,
  );

  const waiting = await eventually(async () => {
    const snapshot = await app.conversations.snapshot(chat.key);

    return PermissionRequestSchema.safeParse(snapshot.permission).data;
  });

  expect(waiting.title).toBe('Run ls');

  // Waiting on the owner puts the chat in Needs you and on the push path, like any question.
  const { ticket } = await app.conversations.snapshot(chat.key);

  expect(ticket).toMatchObject({ status: 'waiting', question: 'Run ls' });
  expect(categoryOf(ticket)).toBe('VISOR_QUESTION');

  expect((await app.needs.read(undefined)).rows).toContainEqual(
    expect.objectContaining({
      kind: 'question',
      source: expect.objectContaining({ kind: 'item' }),
    }),
  );

  // The Visor tools it was handed are the owner's, not its own file and shell tools.
  const [server] = (await sessionNew(log))?.mcpServers ?? [];

  const { url } = z.object({ type: z.literal('http'), url: z.string() }).parse(server);

  expect(new URL(url).pathname).toMatch(/^\/api\/mcp\/chats\/\d+$/);

  const toApi = (address: string) => (input: string | URL | Request, init?: RequestInit) =>
    request(
      new URL(String(input)).pathname,
      { ...init, headers: Object.fromEntries(new Headers(init?.headers)) },
      address,
    );

  const listed = async () => {
    const client = new Client(
      { name: 'test', version: '1' },
      { versionNegotiation: { mode: 'auto' } },
    );

    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        fetch: toApi('127.0.0.1'),
      }),
    );

    const names = (await client.listTools()).tools.map(({ name }) => name);

    await client.close();

    return names;
  };

  const tools = await listed();

  expect(tools).toContain('web_search');
  expect(tools).not.toContain('bash');
  expect(tools).not.toContain('ask_question');
  expect(tools).not.toContain('delegate');
  expect(tools).toContain('todo_list');
  expect(tools).toEqual(expect.arrayContaining(['screen_open', 'voice_note', 'start_chat']));

  const outside = await request(
    new URL(url).pathname,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    '203.0.113.9',
  );

  expect(outside.status).toBe(401);

  const login = await request('/api/auth/sign-in/username', {
    method: 'POST',
    body: JSON.stringify(fixture.credentials),
  });

  const cookie = login.headers.getSetCookie()[0]?.split(';')[0] ?? '';

  const answered = await request(`/api/tickets/${chat.key}/permission`, {
    method: 'POST',
    body: JSON.stringify({ id: waiting.id, optionId: 'allow' }),
    headers: { cookie, 'content-type': 'application/json' },
  });

  expect(await answered.json()).toEqual({ answered: true });

  await eventually(async () => {
    const { messages } = await app.conversations.snapshot(chat.key);

    return messages.some(({ role, text }) => role === 'assistant' && text === 'Hello there.');
  });

  const { messages, permission } = await app.conversations.snapshot(chat.key);

  // What Antigravity did shows on Visor's own cards.
  expect(
    messages.find(({ toolName, toolPhase }) => toolName === 'bash' && toolPhase === 'call')
      ?.toolArguments,
  ).toBe(JSON.stringify({ command: 'ls' }));
  expect(
    JSON.parse(messages.find(({ toolName }) => toolName === 'edit')?.toolArguments ?? '{}'),
  ).toEqual({ path: 'a.txt', edits: [{ oldText: 'one', newText: 'two' }] });
  expect(messages.some(({ toolName }) => toolName === 'antigravity')).toBe(false);
  expect(permission).toBeUndefined();
});

it('says why a turn could not start, once, and answers the next message', async () => {
  let attempts = 0;

  const { app, fixture } = await start(async () => {
    attempts += 1;

    if (attempts === 1) throw new Error('Google server could not be installed.');
  }, false);

  const chat = await app.chats.createChat({ content: 'Hi', mode: 'folder' }, fixture.owner);

  const failure = await eventually(
    async () => (await app.conversations.snapshot(chat.key)).ticket.failure?.message,
  );

  expect(failure).toContain('Google server could not be installed.');

  await app.conversations.message(chat.key, 'Try again', 'followUp', 'request-2');

  await eventually(async () => {
    const { messages, ticket } = await app.conversations.snapshot(chat.key);

    return (
      !ticket.failure &&
      messages.some(({ role, text }) => role === 'assistant' && text === 'Hello there.')
    );
  });
});

it("runs Antigravity in its yolo mode, and keeps the chat's server for its next message", async () => {
  const { app, log, fixture } = await start(undefined, false);
  const chat = await app.chats.createChat({ content: 'Hi', mode: 'folder' }, fixture.owner);

  const calls = async (method: string) =>
    (await readFile(log, 'utf8').catch(() => ''))
      .split('\n')
      .filter((line) => line && (JSON.parse(line) as { method?: string }).method === method).length;

  await eventually(async () => (await calls('session/prompt')) === 1);
  await app.conversations.message(chat.key, 'Again', 'followUp', 'request-2');
  await eventually(async () => (await calls('session/prompt')) === 2);

  expect(await calls('session/set_mode')).toBe(1);
  expect(await calls('initialize')).toBe(1);
});

it("asks Antigravity to compact its own session, and sends it no summary prompt of Visor's", async () => {
  const { app, log, fixture } = await start(undefined, false);
  const chat = await app.chats.createChat({ content: 'Hi', mode: 'folder' }, fixture.owner);

  const prompts = async () =>
    (await readFile(log, 'utf8').catch(() => ''))
      .split('\n')
      .filter(Boolean)
      .map(
        (line) => JSON.parse(line) as { method?: string; params?: { prompt?: { text: string }[] } },
      )
      .filter(({ method }) => method === 'session/prompt')
      .map(({ params }) => params?.prompt?.[0]?.text);

  await eventually(async () => (await prompts()).length === 1);
  await app.conversations.compact(chat.key);
  await eventually(async () => (await prompts()).length === 2);

  expect(await prompts()).toEqual(['Hi', '/compact']);
});

it.each(['auto', 'legacy'] as const)(
  "keeps one visible chat for an outside client's calls, named for it, in the %s protocol",
  async (mode) => {
    const { app, request } = await start(undefined, false);

    const client = new Client(
      { name: 'Claude Code', version: '1' },
      { versionNegotiation: { mode } },
    );

    await client.connect(
      new StreamableHTTPClientTransport(new URL('http://127.0.0.1/api/mcp'), {
        fetch: (input, init) =>
          request(
            new URL(String(input)).pathname,
            { ...init, headers: Object.fromEntries(new Headers(init?.headers)) },
            '127.0.0.1',
          ),
      }),
    );

    await client.callTool({ name: 'todo_list', arguments: {} });
    await client.callTool({ name: 'todo_list', arguments: {} });
    await client.close();

    expect(
      (await app.dashboard()).chats?.filter(({ summary }) => summary === 'Claude Code'),
    ).toHaveLength(1);
  },
);

it('fits a chat made while Antigravity was only a model, once Visor starts', async () => {
  const { app, log, fixture } = await start(undefined, false);
  const chat = await app.chats.createChat({ content: 'Hi', mode: 'folder' }, fixture.owner);

  await eventually(async () =>
    (await app.conversations.snapshot(chat.key)).messages.some(({ role }) => role === 'assistant'),
  );

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
    chat.key
  ];

  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  // As such a chat was saved: without the turn tool.
  await conversation?.commit(async (tx) => {
    const agent = await tx.doc(AgentDoc, conversation.id);

    delete agent.modelTools;
    delete agent.compaction;
  }, BACKGROUND_CONTEXT);

  await fitAntigravityChats(app.harness, app.root);
  await app.conversations.message(chat.key, 'Once more', 'followUp', 'request-2');

  await eventually(
    async () => (await readFile(log, 'utf8')).match(/session\/prompt/g)?.length === 2,
  );
});
