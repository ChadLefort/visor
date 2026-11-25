import { expect, it } from 'bun:test';

import { AGENT_MCP_PATH } from '@visor/shared/agent-mcp';

import { type AgentMcpHost, createAgentMcp } from './agent-mcp';

const host: AgentMcpHost = {
  tools: async () => [
    { name: 'todo_list', description: 'Lists todos', inputSchema: { type: 'object' } },
  ],
  call: async (name, args) => ({
    text: `${name} ${JSON.stringify(args)}`,
    isError: name === 'bad',
  }),
};

const post = (
  mcp: ReturnType<typeof createAgentMcp>,
  body: unknown,
  { token, address = '127.0.0.1' }: { token?: string; address?: string } = {},
) =>
  mcp.routes.request(
    AGENT_MCP_PATH,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
    },
    { address },
  );

it("lists a session's tools and runs a call, for the token it was opened with", async () => {
  const mcp = createAgentMcp();
  const { token } = mcp.open(host);

  const list = await post(mcp, { jsonrpc: '2.0', id: 1, method: 'tools/list' }, { token });

  expect(
    ((await list.json()) as { result: { tools: { name: string }[] } }).result.tools[0]?.name,
  ).toBe('todo_list');

  const call = await post(
    mcp,
    { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'bad', arguments: { a: 1 } } },
    { token },
  );

  expect(await call.json()).toMatchObject({
    id: 2,
    result: { content: [{ type: 'text', text: 'bad {"a":1}' }], isError: true },
  });
});

it('answers a notification with nothing, and turns away a missing, closed or non-loopback caller', async () => {
  const mcp = createAgentMcp();
  const session = mcp.open(host);
  const request = { jsonrpc: '2.0', id: 1, method: 'ping' };

  expect(
    (
      await post(
        mcp,
        { jsonrpc: '2.0', method: 'notifications/initialized' },
        { token: session.token },
      )
    ).status,
  ).toBe(202);
  expect((await post(mcp, request)).status).toBe(401);
  expect((await post(mcp, request, { token: 'guess' })).status).toBe(401);
  expect((await post(mcp, request, { token: session.token, address: '192.168.1.20' })).status).toBe(
    403,
  );

  session.close();

  expect((await post(mcp, request, { token: session.token })).status).toBe(401);
});
