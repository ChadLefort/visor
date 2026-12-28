import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { createModels } from '@earendil-works/pi-ai/models';
import { fauxProvider } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createFakeTurn } from '@visor/antigravity/fake-turn';
import type { TurnParts } from '@visor/antigravity/turn-tool';
import { PermissionRequestSchema } from '@visor/shared/agents/agent-access';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { alertMessage } from '~/server/push/apns-alerts';
import { openApplication } from '~/server/runtime/application';
import { seedProjects } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createMemorySettings } from '~/server/settings/settings.fixture';

import { createApiHandler } from '../api/api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
});

const start = async (ready: TurnParts['ready'] = async () => undefined, ask = true) => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-antigravity-'));
  const config = loadConfig({});
  const fixture = await createAuthFixture(config.origin);
  const { parts, log, relay } = createFakeTurn({ folder: directory, ready, ask });
  const faux = fauxProvider({ provider: 'antigravity', models: [{ id: 'gemini-fake' }] });
  const models = createModels();

  models.setProvider({ ...faux.provider, stream: relay as never, streamSimple: relay });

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
    await rm(directory, { recursive: true, force: true });
  });

  await seedProjects(app, [dirname(fixture.database)]);

  const request = (path: string, init: RequestInit = {}, address?: string) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        ...init,
        headers: {
          host: new URL(config.origin).host,
          origin: config.origin,
          ...Object.fromEntries(new Headers(init.headers)),
        },
      }),
      address,
    );

  return { app, request, log, fixture };
};

const sentParams = async (log: string, sent: string) => {
  const lines = (await readFile(log, 'utf8')).split('\n').filter(Boolean);

  return lines
    .map(
      (line) =>
        JSON.parse(line) as {
          method?: string;
          params?: { mcpServers?: unknown[]; modeId?: string };
        },
    )
    .find(({ method }) => method === sent)?.params;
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

  const { ticket } = await app.conversations.snapshot(chat.key);

  expect(ticket).toMatchObject({ status: 'waiting', question: 'Run ls' });
  expect(
    alertMessage({ title: '', body: '', path: '', tag: ticket.key }, ticket).content.category,
  ).toBe('VISOR_QUESTION');

  expect((await app.needs.read(undefined)).rows).toContainEqual(
    expect.objectContaining({
      kind: 'question',
      source: expect.objectContaining({ kind: 'item' }),
    }),
  );

  expect((await sentParams(log, 'session/set_mode'))?.modeId).toBe('yolo');

  const [server] = (await sentParams(log, 'session/new'))?.mcpServers ?? [];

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

  const toApi = (input: string | URL | Request, init?: RequestInit) => {
    const target =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    return request(
      new URL(target).pathname,
      { ...init, headers: Object.fromEntries(new Headers(init?.headers)) },
      '127.0.0.1',
    );
  };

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
  const listed = (await turn.listTools()).tools;
  const tools = listed.map(({ name }) => name);

  expect(tools).toContain('web_search');
  expect(tools).not.toContain('bash');
  expect(tools).not.toContain('ask');
  expect(tools).toEqual(expect.arrayContaining(['screen', 'voice_note', 'hand_off']));
  expect(listed.find(({ name }) => name === 'hand_off')?.inputSchema.properties?.action).toEqual({
    type: 'string',
    enum: ['chat'],
  });

  const unsigned = await request(
    new URL(url).pathname,
    { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' },
    '127.0.0.1',
  );

  expect(unsigned.status).toBe(401);

  expect(await turn.callTool({ name: 'web_fetch', arguments: {} })).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('url') }],
  });

  expect(await turn.callTool({ name: 'cron', arguments: { action: 'list' } })).toMatchObject({
    content: [{ type: 'text', text: 'There are no crons yet.' }],
  });

  const { token } = await app.mcpTokens.clients.create({ name: 'Claude Code', tier: 'read' });
  const claude = await connect(`Bearer ${token}`);
  const allowed = (await claude.listTools()).tools.map(({ name }) => name);

  expect(allowed).toContain('web_search');
  expect(allowed).not.toContain('hand_off');
  expect(allowed).toContain('screen');
  expect(
    await claude.callTool({ name: 'screen', arguments: { action: 'open', url: 'https://x.test' } }),
  ).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('tier') }],
  });

  expect(
    await claude.callTool({ name: 'todos', arguments: { action: 'add', title: 'Nope' } }),
  ).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('tier') }],
  });

  expect(await claude.callTool({ name: 'web_fetch', arguments: {} })).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: expect.stringContaining('url') }],
  });

  const login = await request('/api/auth/sign-in', {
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

type McpClientOptions = NonNullable<ConstructorParameters<typeof Client>[1]>;

const connectMcp = async (
  request: Awaited<ReturnType<typeof start>>['request'],
  token: string,
  options: McpClientOptions,
) => {
  const client = new Client({ name: 'someone else', version: '1' }, options);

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

it.each(['auto', 'legacy'] as const)(
  "keeps one visible chat for a client's calls, named for it and showing each one, in the %s protocol",
  async (mode) => {
    const { app, request } = await start(undefined, false);
    const { token } = await app.mcpTokens.clients.create({ name: 'Claude Code', tier: 'act' });

    const connect = () => connectMcp(request, token, { versionNegotiation: { mode } });

    const client = await connect();

    expect(
      await client.callTool({ name: 'todos', arguments: { action: 'list' } }),
    ).not.toMatchObject({
      isError: true,
    });
    await client.callTool({ name: 'todos', arguments: { action: 'list', status: 'not one' } });
    await client.close();

    const chats = (await app.dashboard()).chats?.filter(({ summary }) => summary === 'Claude Code');

    expect(chats).toHaveLength(1);

    const cards = (await app.conversations.snapshot(chats?.[0]?.key ?? '')).messages.filter(
      ({ toolName }) => toolName === 'todos',
    );

    expect(cards.map(({ toolPhase, error }) => [toolPhase, error ?? false])).toEqual([
      ['call', false],
      ['result', false],
      ['call', false],
      ['result', true],
    ]);

    await app.mcpTokens.clients.revoke('Claude Code');

    await expect(connect()).rejects.toThrow();
  },
);

it('takes a tool turned off in Settings away from a client that is listening', async () => {
  const { app, request } = await start(undefined, false);
  const { token } = await app.mcpTokens.clients.create({ name: 'Claude Code', tier: 'act' });
  let heard: string[] | undefined;

  const client = await connectMcp(request, token, {
    versionNegotiation: { mode: 'auto' },
    listChanged: {
      tools: { onChanged: (_error, tools) => (heard = tools?.map(({ name }) => name)) },
    },
  });

  expect((await client.listTools()).tools.map(({ name }) => name)).toContain('todos');

  const { revision, settings } = await app.settings.snapshot();

  await app.settings.update({ revision, settings: { ...settings, disabledTools: ['todos'] } });
  await eventually(() => heard !== undefined);

  expect(heard).toContain('calendar');
  expect(heard).not.toContain('todos');

  await client.close();
});
