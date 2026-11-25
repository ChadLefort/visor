import { afterEach, expect, it } from 'bun:test';

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { AGENT_MCP_PATH } from '@visor/shared/agent-mcp';

import { createAgentMcp, type McpTool } from './agent-mcp';
import { createClients } from './clients';
import { createMcpRoute } from './route';

const tool = (name: string, run: McpTool['run'], extra: Partial<McpTool> = {}): McpTool => ({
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
  ...extra,
});

const TOOLS = [
  tool(
    'todo_list',
    async ({ count }) => ({
      content: [{ type: 'text', text: `${String(count)} todos` }],
      structured: { total: count },
      isError: false,
    }),
    {
      outputSchema: {
        type: 'object',
        properties: { total: { type: 'integer' } },
        required: ['total'],
      },
    },
  ),
  tool('cron_run', async () => {
    throw new Error('The cron is off.');
  }),
  tool('cron_delete', async () => ({
    content: [{ type: 'text', text: 'No such cron.' }],
    isError: true,
  })),
];

const cleanup: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0)) await close();
});

const ORIGIN = 'http://127.0.0.1:3000';

const start = () => {
  const mcp = createAgentMcp({ tools: async () => TOOLS }, createClients());
  const route = createMcpRoute(mcp, { origin: ORIGIN, signedIn: async () => false });

  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => route.fetch(request, { address: '127.0.0.1' }),
  });

  cleanup.push(
    () => server.stop(true),
    () => mcp.close(),
  );

  return new URL(`http://127.0.0.1:${server.port}${AGENT_MCP_PATH}`);
};

const connect = async (url: URL, mode: 'legacy' | 'auto') => {
  const client = new Client({ name: 'test', version: '1' }, { versionNegotiation: { mode } });

  await client.connect(new StreamableHTTPClientTransport(url));
  cleanup.push(() => client.close());

  return client;
};

it.each([
  ['legacy', 'legacy', '2025-11-25'],
  ['auto', 'modern', '2026-07-28'],
] as const)('serves its tools in the %s handshake', async (mode, era, version) => {
  const client = await connect(start(), mode);

  expect(client.getProtocolEra()).toBe(era);
  expect(client.getNegotiatedProtocolVersion()).toBe(version);

  const { tools } = await client.listTools();

  expect(tools.map(({ name }) => name)).toEqual(['cron_delete', 'cron_run', 'todo_list']);

  expect(tools.find(({ name }) => name === 'todo_list')).toMatchObject({
    title: 'The todo_list',
    annotations: { readOnlyHint: true, destructiveHint: false },
    outputSchema: { properties: { total: { type: 'integer' } } },
  });

  expect(await client.callTool({ name: 'todo_list', arguments: { count: 3 } })).toMatchObject({
    content: [{ type: 'text', text: '3 todos' }],
    structuredContent: { total: 3 },
  });
});

it('hands a tool its own failure and a bad call back as results, not as protocol errors', async () => {
  const client = await connect(start(), 'auto');

  expect(await client.callTool({ name: 'cron_run', arguments: { count: 1 } })).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: 'The cron is off.' }],
  });

  expect(await client.callTool({ name: 'cron_delete', arguments: { count: 1 } })).toMatchObject({
    isError: true,
    content: [{ type: 'text', text: 'No such cron.' }],
  });

  expect(await client.callTool({ name: 'todo_list', arguments: { count: 'many' } })).toMatchObject({
    isError: true,
  });
});

const refusal = (
  address: string,
  headers: Record<string, string>,
  { signedIn = false } = {},
  path: string = AGENT_MCP_PATH,
) => {
  const route = createMcpRoute(createAgentMcp({ tools: async () => TOOLS }, createClients()), {
    origin: ORIGIN,
    signedIn: async () => signedIn,
  });

  return route.request(
    path,
    {
      method: 'POST',
      headers: {
        host: '127.0.0.1:3000',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...headers,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
    },
    { address },
  );
};

it('is open on this machine, and to a sign-in anywhere else', async () => {
  expect((await refusal('127.0.0.1', {})).status).toBe(200);
  expect((await refusal('127.0.0.1', {}, {}, `${AGENT_MCP_PATH}/chats/7`)).status).toBe(200);
  expect((await refusal('203.0.113.9', {})).status).toBe(401);
  expect((await refusal('203.0.113.9', {}, { signedIn: true })).status).toBe(200);
});

it("turns away another site's page, and a name made to point at this machine", async () => {
  expect((await refusal('127.0.0.1', { origin: 'https://evil.example' })).status).toBe(403);
  expect((await refusal('127.0.0.1', { host: 'rebind.example' })).status).toBe(403);
});
