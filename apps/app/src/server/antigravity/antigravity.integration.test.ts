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

  // The Visor tools it was handed are the owner's, not its own file and shell tools, and they
  // come with a token that names this chat.
  const [server] = (await sessionNew(log))?.mcpServers ?? [];

  const { url, headers } = z
    .object({
      type: z.literal('http'),
      url: z.string(),
      headers: z.array(z.object({ name: z.string(), value: z.string() })),
    })
    .parse(server);

  expect(new URL(url).pathname).toBe('/api/mcp');
  expect(headers).toEqual([
    { name: 'Authorization', value: expect.stringMatching(/^Bearer vmcp_[\w-]{43}$/) },
  ]);

  const toApi = (input: string | URL | Request, init?: RequestInit) =>
    request(
      new URL(String(input)).pathname,
      { ...init, headers: Object.fromEntries(new Headers(init?.headers)) },
      '127.0.0.1',
    );

  const connect = async (authorization: string) => {
    const client = new Client(
      { name: 'test', version: '1' },
      { versionNegotiation: { mode: 'auto' } },
    );

    await client.connect(
      new StreamableHTTPClientTransport(new URL(url), {
        fetch: toApi,
        requestInit: { headers: { authorization } },
      }),
    );
    cleanups.push(() => client.close());

    return client;
  };

  const turn = await connect(headers[0]?.value ?? '');
  const tools = (await turn.listTools()).tools.map(({ name }) => name);

  expect(tools).toContain('web_search');
  expect(tools).not.toContain('bash');
  expect(tools).not.toContain('ask_question');
  expect(tools).not.toContain('delegate');
  expect(tools).toEqual(expect.arrayContaining(['screen_open', 'voice_note', 'start_chat']));

  const unsigned = await request(
    new URL(url).pathname,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    '127.0.0.1',
  );

  expect(unsigned.status).toBe(401);

  // A call runs as one of this chat's own tool calls: checked the way a model's is, and in this chat.
  expect(await turn.callTool({ name: 'web_fetch', arguments: {} })).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('url') }],
  });

  expect(await turn.callTool({ name: 'cron_list', arguments: {} })).toMatchObject({
    content: [{ type: 'text', text: 'There are no crons yet.' }],
  });

  // A client the owner let in has a chat of its own, and only what its tier allows.
  const { token } = await app.mcpTokens.clients.create({ name: 'Claude Code', tier: 'read' });
  const claude = await connect(`Bearer ${token}`);
  const allowed = (await claude.listTools()).tools.map(({ name }) => name);

  expect(allowed).toContain('web_search');
  expect(allowed).not.toContain('start_chat');
  expect(allowed).not.toContain('screen_open');

  expect(await claude.callTool({ name: 'web_fetch', arguments: {} })).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('url') }],
  });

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
  "keeps one visible chat for a client's calls, named for it and showing each one, in the %s protocol",
  async (mode) => {
    const { app, request } = await start(undefined, false);
    const { token } = await app.mcpTokens.clients.create({ name: 'Claude Code', tier: 'act' });

    const connect = async () => {
      const client = new Client(
        { name: 'someone else', version: '1' },
        { versionNegotiation: { mode } },
      );

      await client.connect(
        new StreamableHTTPClientTransport(new URL('http://127.0.0.1/api/mcp'), {
          requestInit: { headers: { authorization: `Bearer ${token}` } },
          fetch: (input, init) =>
            request(
              new URL(String(input)).pathname,
              { ...init, headers: Object.fromEntries(new Headers(init?.headers)) },
              '127.0.0.1',
            ),
        }),
      );

      return client;
    };

    const client = await connect();

    expect(await client.callTool({ name: 'todo_list', arguments: {} })).not.toMatchObject({
      isError: true,
    });
    await client.callTool({ name: 'todo_list', arguments: { status: 'not one' } });
    await client.close();

    const chats = (await app.dashboard()).chats?.filter(({ summary }) => summary === 'Claude Code');

    expect(chats).toHaveLength(1);

    const cards = (await app.conversations.snapshot(chats?.[0]?.key ?? '')).messages.filter(
      ({ toolName }) => toolName === 'todo_list',
    );

    expect(cards.map(({ toolPhase, error }) => [toolPhase, error ?? false])).toEqual([
      ['call', false],
      ['result', false],
      ['call', false],
      ['result', true],
    ]);

    // The owner takes the client back out, and its token stops at the next request.
    await app.mcpTokens.clients.revoke('Claude Code');

    await expect(connect()).rejects.toThrow();
  },
);
