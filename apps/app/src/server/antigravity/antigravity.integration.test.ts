import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { createFakeTurn } from '@visor/antigravity/fake-turn';
import type { TurnParts } from '@visor/antigravity/turn-tool';
import { permissionOf } from '@visor/shared/agent-access';
import { AGENT_MCP_URL_ENV } from '@visor/shared/agent-mcp';
import { INTERACTIVE_ONLY } from '@visor/shared/agent-turn';
import { eventually } from '@visor/testing/eventually.fixture';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { createMemorySecretRows } from '@/server/database/secret-rows';
import { openApplication } from '@/server/runtime/application';
import { seedProjects } from '@/server/runtime/application.fixture';
import { loadConfig } from '@/server/runtime/config.fixture';
import { createMemorySettings } from '@/server/settings/settings.fixture';
import { BoardDoc } from '@/server/workflow/documents';
import { AGENT_REPORT_ENTRY } from '@/server/workflow/subagents/documents';

import { createApiHandler } from '../api';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0)) await close();
});

// A chat on an Antigravity model whose server is the fake one, which asks before it runs a command.
const start = async (
  ready: TurnParts['ready'] = async () => undefined,
  ask = true,
  fixtureReplies: AssistantMessage[] = [],
) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-antigravity-'));
  const config = loadConfig({});
  const fixture = await createAuthFixture(config.origin);
  const { parts, log, relay } = createFakeTurn({ folder, ready, ask });
  const faux = fauxProvider({ provider: 'antigravity', models: [{ id: 'gemini-fake' }] });
  const models = createModels();

  models.setProvider({ ...faux.provider, stream: relay as never, streamSimple: relay as never });

  // Another model's chat, for what an agent in it asks for.
  const other = fauxProvider({ provider: 'fixture', models: [{ id: 'fixture' }] });

  other.setResponses(fixtureReplies);
  models.setProvider(other.provider);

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
    cliCapabilities: async () => ({
      status: 'ready',
      cli: { id: 'default', version: '1' },
      capabilities: ['mcp-bridge'],
      others: [],
    }),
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

    return permissionOf(snapshot.tools);
  });

  expect(waiting.title).toBe('Run ls');

  // The Visor tools it was handed are reachable from this machine with the token it got, and are
  // not its own file and shell tools.
  const [server] = (await sessionNew(log))?.mcpServers ?? [];

  const env = Object.fromEntries(
    ((server as { env: { name: string; value: string }[] }).env ?? []).map((item) => [
      item.name,
      item.value,
    ]),
  );

  const path = new URL(env[AGENT_MCP_URL_ENV] ?? '').pathname;
  const token = env.VISOR_MCP_TOKEN ?? '';
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });

  const listed = await request(
    path,
    { method: 'POST', body, headers: { authorization: `Bearer ${token}` } },
    '127.0.0.1',
  );

  const tools = (
    (await listed.json()) as { result: { tools: { name: string }[] } }
  ).result.tools.map(({ name }) => name);

  expect(tools).toContain('web_search');
  expect(tools).not.toContain('bash');
  expect(tools).not.toContain('ask_question');
  expect(
    (
      await request(
        path,
        { method: 'POST', body, headers: { authorization: `Bearer ${token}` } },
        '203.0.113.9',
      )
    ).status,
  ).toBe(403);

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

  const { messages, tools: live } = await app.conversations.snapshot(chat.key);

  expect(messages.some(({ toolName }) => toolName === 'mcp__antigravity__execute')).toBe(true);
  expect(messages.some(({ toolName }) => toolName === 'antigravity')).toBe(false);
  expect(permissionOf(live)).toBeUndefined();
  // The turn's token stops working with it.
  expect(
    (
      await request(
        path,
        { method: 'POST', body, headers: { authorization: `Bearer ${token}` } },
        '127.0.0.1',
      )
    ).status,
  ).toBe(401);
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

const failureOf = (app: Awaited<ReturnType<typeof start>>['app'], key: string) =>
  eventually(async () => (await app.conversations.snapshot(key)).ticket.failure?.message);

it("doesn't answer a message that isn't the owner's, like a subagent's report", async () => {
  const { app, log, fixture } = await start(undefined, false);
  const chat = await app.chats.createChat({ content: 'Hi', mode: 'folder' }, fixture.owner);

  await eventually(async () =>
    (await app.conversations.snapshot(chat.key)).messages.some(({ role }) => role === 'assistant'),
  );

  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[
    chat.key
  ];

  const conversation = id && (await app.harness.conversation(id, BACKGROUND_CONTEXT));

  await conversation?.submit(
    {
      type: 'input',
      content: 'Report from the helper: the build is green.',
      requestId: 'report-1',
      entry: { kind: AGENT_REPORT_ENTRY, data: { name: 'Helper' } },
    },
    BACKGROUND_CONTEXT,
  );

  expect(await failureOf(app, chat.key)).toContain(INTERACTIVE_ONLY);
  expect((await readFile(log, 'utf8')).match(/session\/prompt/g)).toHaveLength(1);
});

it("doesn't let an agent start a chat on Antigravity", async () => {
  const { app, fixture } = await start(undefined, false, [
    fauxAssistantMessage(
      fauxToolCall('start_chat', { prompt: 'Do the thing.', model: 'antigravity/gemini-fake' }),
      { stopReason: 'toolUse' },
    ),
    fauxAssistantMessage('Done.'),
  ]);

  const chat = await app.chats.createChat(
    {
      content: 'Start a chat for me.',
      mode: 'folder',
      agent: { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'off' },
    },
    fixture.owner,
  );

  await eventually(async () =>
    (await app.conversations.snapshot(chat.key)).messages.some(
      ({ toolName, toolPhase, text }) =>
        toolName === 'start_chat' && toolPhase === 'result' && text.includes(INTERACTIVE_ONLY),
    ),
  );

  expect(
    (await app.dashboard()).chats?.some(({ provider }) => provider === 'antigravity'),
  ).toBeFalsy();
});

it('offers the permission modes Antigravity advertises, on Full access until the owner chooses another', async () => {
  const { app, fixture } = await start(undefined, false);
  const chat = await app.chats.createChat({ content: 'Hi', mode: 'folder' }, fixture.owner);

  expect(await app.conversations.access(chat.key)).toEqual({
    current: 'yolo',
    choices: [
      { id: 'default', label: 'Default' },
      { id: 'auto_edit', label: 'Auto Edit' },
      { id: 'yolo', label: 'Full access' },
    ],
  });

  await app.conversations.setAccess(chat.key, 'default');
  await app.conversations.setAccess(chat.key, 'not-a-mode');

  expect((await app.conversations.access(chat.key))?.current).toBe('default');
});
