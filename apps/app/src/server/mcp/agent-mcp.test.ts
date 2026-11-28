import { afterEach, expect, it } from 'bun:test';

import type { ConversationId } from '@earendil-works/pi-durable';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { AGENT_MCP_PATH } from '@visor/shared/agent-mcp';

import { createAgentMcp, type McpTool } from './agent-mcp';
import { createMemoryMcpClientRows } from './client-rows';
import { createMcpRoute } from './route';
import { createMcpTokens, type McpIdentity } from './tokens';

const tool = (name: string, run: McpTool['run']): McpTool => ({
  name,
  title: `The ${name}`,
  description: `Does ${name}.`,
  inputSchema: {
    type: 'object',
    properties: { count: { type: 'integer', minimum: 1 } },
    required: ['count'],
    additionalProperties: false,
  },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  run,
});

// What each caller is: the tools answer with it, so a test sees whose call ran.
const who = (identity: McpIdentity) =>
  identity.kind === 'chat' ? `chat ${String(identity.conversationId)}` : identity.client.name;

const toolsFor = (identity: McpIdentity) => [
  tool('todo_list', async ({ count }) => ({
    content: [{ type: 'text', text: `${String(count)} todos for ${who(identity)}` }],
    isError: false,
  })),
  tool('cron_delete', async () => ({
    content: [{ type: 'text', text: 'No such cron.' }],
    isError: true,
  })),
  ...(identity.tier === 'read'
    ? []
    : [
        tool('todo_add', async () => ({
          content: [{ type: 'text', text: 'Added.' }],
          isError: false,
        })),
      ]),
];

const cleanup: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});

const ORIGIN = 'https://visor.example';

const open = () => {
  const tokens = createMcpTokens(createMemoryMcpClientRows());
  const mcp = createAgentMcp({ tools: async (identity) => toolsFor(identity) });
  const finished: Request[] = [];

  const route = createMcpRoute(mcp, {
    origin: ORIGIN,
    tokens,
    finish: (request) => () => finished.push(request),
  });

  cleanup.push(() => mcp.close());

  return { tokens, route, finished };
};

const serve = ({ route }: ReturnType<typeof open>) => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => route.fetch(request, { address: '127.0.0.1' }),
  });

  cleanup.push(() => server.stop(true));

  return new URL(`http://127.0.0.1:${server.port}${AGENT_MCP_PATH}`);
};

const connect = async (url: URL, token: string, mode: 'legacy' | 'auto' = 'auto') => {
  const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } });

  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  cleanup.push(() => client.close());

  return client;
};

it.each([
  ['legacy', 'legacy', '2025-11-25'],
  ['auto', 'modern', '2026-07-28'],
] as const)('serves a token its tools in the %s handshake', async (mode, era, version) => {
  const app = open();
  const { token } = await app.tokens.clients.create({ name: 'Claude Code', tier: 'act' });
  const client = await connect(serve(app), token, mode);

  expect(client.getProtocolEra()).toBe(era);
  expect(client.getNegotiatedProtocolVersion()).toBe(version);

  const { tools } = await client.listTools();

  expect(tools.map(({ name }) => name)).toEqual(['todo_list', 'cron_delete', 'todo_add']);

  expect(tools.find(({ name }) => name === 'todo_list')).toMatchObject({
    title: 'The todo_list',
    annotations: { readOnlyHint: true, destructiveHint: false },
    inputSchema: { properties: { count: { type: 'integer', minimum: 1 } }, required: ['count'] },
  });

  expect(await client.callTool({ name: 'todo_list', arguments: { count: 3 } })).toMatchObject({
    content: [{ type: 'text', text: '3 todos for Claude Code' }],
  });

  // A tool's own refusal is a result, not a protocol error.
  expect(await client.callTool({ name: 'cron_delete', arguments: { count: 1 } })).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: 'No such cron.' }],
  });
});

it("gives a token only its own tier's tools, to list or to call by name", async () => {
  const app = open();
  const { token } = await app.tokens.clients.create({ name: 'Reader', tier: 'read' });
  const client = await connect(serve(app), token);

  expect((await client.listTools()).tools.map(({ name }) => name)).toEqual([
    'todo_list',
    'cron_delete',
  ]);

  const refused = await client.callTool({ name: 'todo_add', arguments: { count: 1 } }).then(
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
  const call = { name: 'todo_list', arguments: { count: 1 } };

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

  // Only POST is answered, the same with a token or without, so no client is asked for one there.
  for (const authorization of [`Bearer ${token}`, undefined])
    expect(
      (
        await app.route.request(
          AGENT_MCP_PATH,
          { headers: { host: '127.0.0.1:4310', ...(authorization ? { authorization } : {}) } },
          { address: '127.0.0.1' },
        )
      ).status,
    ).toBe(405);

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

  // A 2025 client's request is answered as an event stream.
  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  const read = await post(app, { token, body });

  expect(read.headers.get('content-type')).toBe('text/event-stream');
  expect(app.finished).toHaveLength(0);

  expect(await read.text()).toContain('todo_list');
  expect(app.finished).toHaveLength(1);

  const dropped = await post(app, { token, body });

  await dropped.body?.cancel();

  expect(app.finished).toHaveLength(2);
});
