import { heapStats } from 'bun:jsc';
import { afterEach, expect, it } from 'bun:test';

import type { ConversationId } from '@earendil-works/pi-durable';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';
import { eventually } from '@visor/testing/eventually.fixture';

import { answers, closeAgentMcp, connect, openAgentMcp, serve, tool } from './agent-mcp.fixture';
import type { McpIdentity } from './tokens';

afterEach(closeAgentMcp);

const who = (identity: McpIdentity) =>
  identity.kind === 'chat' ? `chat ${String(identity.conversationId)}` : identity.client.name;

const toolsFor = (identity: McpIdentity) => [
  tool('todos', async ({ count }) => ({
    content: [{ type: 'text', text: `${JSON.stringify(count)} todos for ${who(identity)}` }],
    isError: false,
  })),
  tool('cron', async () => ({
    content: [{ type: 'text', text: 'No such cron.' }],
    isError: true,
  })),
  ...(identity.tier === 'read' ? [] : [tool('calendar', answers('Added.'))]),
];

const open = () => openAgentMcp(async (identity) => toolsFor(identity));

it.each([
  ['legacy', 'legacy', '2025-11-25'],
  ['auto', 'modern', '2026-07-28'],
] as const)('serves a token its tools in the %s handshake', async (mode, era, version) => {
  const app = open();
  const { token } = await app.tokens.clients.create({ name: 'Claude Code', tier: 'act' });
  const client = await connect(serve(app), token, { versionNegotiation: { mode } });

  expect(client.getProtocolEra()).toBe(era);
  expect(client.getNegotiatedProtocolVersion()).toBe(version);

  const { tools } = await client.listTools();

  expect(tools.map(({ name }) => name)).toEqual(['todos', 'cron', 'calendar']);

  expect(tools.find(({ name }) => name === 'todos')).toMatchObject({
    title: 'The todos',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: { properties: { count: { type: 'integer', minimum: 1 } }, required: ['count'] },
  });

  expect(await client.callTool({ name: 'todos', arguments: { count: 3 } })).toMatchObject({
    content: [{ type: 'text', text: '3 todos for Claude Code' }],
  });

  expect(await client.callTool({ name: 'cron', arguments: { count: 1 } })).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: 'No such cron.' }],
  });
});

it("gives a token only its own tier's tools, to list or to call by name", async () => {
  const app = open();
  const { token } = await app.tokens.clients.create({ name: 'Reader', tier: 'read' });
  const client = await connect(serve(app), token);

  expect((await client.listTools()).tools.map(({ name }) => name)).toEqual(['todos', 'cron']);

  const refused = await client.callTool({ name: 'calendar', arguments: { count: 1 } }).then(
    (result) => result.isError === true,
    () => true,
  );

  expect(refused).toBe(true);
});

it("answers a chat's token and a client's each as the caller its token names", async () => {
  const app = open();
  const url = serve(app);
  const chat = await connect(url, app.tokens.openChat(7 as ConversationId));
  const { token } = await app.tokens.clients.create({ name: 'Codex', tier: 'act' });
  const codex = await connect(url, token);
  const call = { name: 'todos', arguments: { count: 1 } };

  expect(await chat.callTool(call)).toMatchObject({ content: [{ text: '1 todos for chat 7' }] });
  expect(await codex.callTool(call)).toMatchObject({ content: [{ text: '1 todos for Codex' }] });
});

const PING = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });

const post = (
  { route }: ReturnType<typeof open>,
  {
    address = '127.0.0.1',
    token,
    headers = {},
    path = AGENT_MCP_PATH,
    body = PING,
  }: {
    address?: string;
    token?: string;
    headers?: Record<string, string>;
    path?: string;
    body?: string;
  },
) =>
  route.request(
    path,
    {
      method: 'POST',
      headers: {
        host: '127.0.0.1:4310',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...headers,
      },
      body,
    },
    { address },
  );

it('asks every caller for a token, on this machine as anywhere else', async () => {
  const app = open();
  const { token } = await app.tokens.clients.create({ name: 'Claude Code', tier: 'act' });
  const chat = app.tokens.openChat(7 as ConversationId);

  for (const address of ['127.0.0.1', '::1', '203.0.113.9']) {
    const refused = await post(app, { address });

    expect([address, refused.status]).toEqual([address, 401]);
    expect(refused.headers.get('www-authenticate')).toBe('Bearer');
    expect((await post(app, { address, token: 'vmcp_not-one-of-ours' })).status).toBe(401);
    expect((await post(app, { address, token })).status).toBe(200);
    expect((await post(app, { address, token: chat })).status).toBe(200);
  }

  for (const authorization of [`Bearer ${token}`, undefined]) {
    expect(
      (
        await app.route.request(
          AGENT_MCP_PATH,
          { headers: { host: '127.0.0.1:4310', ...(authorization ? { authorization } : {}) } },
          { address: '127.0.0.1' },
        )
      ).status,
    ).toBe(405);
  }

  await app.tokens.clients.revoke('Claude Code');
  app.tokens.closeChat(chat);

  expect((await post(app, { token })).status).toBe(401);
  expect((await post(app, { token: chat })).status).toBe(401);
});

it('serves no path that names a chat, token or not', async () => {
  const app = open();
  const token = app.tokens.openChat(7 as ConversationId);
  const path = `${AGENT_MCP_PATH}/chats/8`;

  expect((await post(app, { path })).status).toBe(401);
  expect((await post(app, { path, token })).status).toBe(404);
});

it("turns away another site's page and a name made to point at this machine, and takes its own name behind a proxy", async () => {
  const app = open();
  const token = app.tokens.openChat(7 as ConversationId);

  const status = async (headers: Record<string, string>) =>
    (await post(app, { token, headers })).status;

  expect(await status({ origin: 'https://evil.example' })).toBe(403);
  expect(await status({ host: 'rebind.example' })).toBe(403);
  expect(await status({ 'sec-fetch-site': 'cross-site' })).toBe(403);
  // A reverse proxy on this machine forwards the public Host from a loopback address.
  expect(await status({ host: 'visor.example' })).toBe(200);
  expect(await status({ host: 'localhost:4310' })).toBe(200);
});

it('refuses a body past the size the protocol allows', async () => {
  const app = open();
  const token = app.tokens.openChat(7 as ConversationId);

  const body = JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    method: 'ping',
    params: { pad: 'x'.repeat(5 * 1024 * 1024) },
  });

  expect((await post(app, { token, body })).status).toBe(413);
});

it('releases a request answered as a stream once the stream was read, or dropped unread', async () => {
  const app = open();
  const token = app.tokens.openChat(7 as ConversationId);

  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const read = await post(app, { token, body });

  expect(read.headers.get('content-type')).toBe('text/event-stream');
  expect(app.finished).toHaveLength(0);

  expect(await read.text()).toContain('todos');
  expect(app.finished).toHaveLength(1);

  const dropped = await post(app, { token, body });

  await dropped.body?.cancel();

  expect(app.finished).toHaveLength(2);
});

it('lets go of a 2025 request once it was answered, though its client stays', async () => {
  const app = open();
  const { token } = await app.tokens.clients.create({ name: 'Codex', tier: 'act' });
  const identity = await app.tokens.identify(token);

  if (!identity) throw new Error('The token names no one.');

  const call = async () => {
    const answered = await app.mcp.fetch(
      new Request(`http://127.0.0.1${AGENT_MCP_PATH}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name: 'todos', arguments: { count: 1 } },
        }),
      }),
      identity,
    );

    expect(await answered.text()).toContain('1 todos for Codex');
  };

  const signals = () => {
    Bun.gc(true);

    return heapStats().objectTypeCounts.AbortSignal ?? 0;
  };

  await call();

  const before = signals();

  for (let count = 0; count < 50; count += 1) await call();

  await eventually(() => signals() < before + 25);
});

it('tells a listening client that its tools changed, and promises a 2025 one nothing', async () => {
  const offered = [tool('todos', answers('ok'))];
  const app = openAgentMcp(async () => offered);
  const url = serve(app);
  const { token } = await app.tokens.clients.create({ name: 'Claude Code', tier: 'act' });
  const heard: string[][] = [];

  const client = await connect(url, token, {
    listChanged: {
      tools: {
        onChanged: (_error, tools) => heard.push((tools ?? []).map(({ name }) => name)),
      },
    },
  });

  expect(client.getServerCapabilities()?.tools).toEqual({ listChanged: true });

  offered.push(tool('calendar', answers('Added.')));
  await app.mcp.toolsChanged();
  await eventually(() => heard.length > 0);

  expect(heard).toEqual([['todos', 'calendar']]);

  const legacy = await connect(url, token, { versionNegotiation: { mode: 'legacy' } });

  expect(legacy.getServerCapabilities()?.tools).toEqual({ listChanged: false });
  expect(Object.keys(legacy.getServerCapabilities()?.extensions ?? {})).toEqual([
    'io.modelcontextprotocol/skills',
  ]);
});

it('answers tools/list for a token with no tools', async () => {
  const app = openAgentMcp(async () => []);
  const { token } = await app.tokens.clients.create({ name: 'Reader', tier: 'read' });
  const client = await connect(serve(app), token);

  expect((await client.listTools()).tools).toEqual([]);
});
