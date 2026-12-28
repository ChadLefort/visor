import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import type { ClientOptions } from '@modelcontextprotocol/client';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';

import { createAgentMcp } from './agent-mcp';
import type { McpSession, McpTool } from './agent-mcp';
import { createMemoryMcpClientRows } from './client-rows';
import type { LongCallTiming } from './long-calls';
import { createMcpRoute } from './route';
import { createMcpTokens } from './tokens';

export const tool = (
  name: string,
  run: McpTool['run'],
  annotations: McpTool['annotations'] = {},
): McpTool => ({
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
    ...annotations,
  },
  run,
});

export const answers =
  (text: string): McpTool['run'] =>
  async () => ({ content: [{ type: 'text', text }], isError: false });

const cleanup: (() => Promise<void> | void)[] = [];

export const closeAgentMcp = async () => {
  for (const close of cleanup.splice(0)) await close();
};

export const openAgentMcp = (tools: McpSession['tools'], timing?: LongCallTiming) => {
  const mcp = createAgentMcp({ tools }, timing);

  const tokens = createMcpTokens(createMemoryMcpClientRows(), {
    revoked: () => void tokens.clients.list().then(mcp.keepClients),
  });

  const finished: Request[] = [];

  const route = createMcpRoute(mcp, {
    origin: 'https://visor.example',
    tokens,
    finish: (request) => () => finished.push(request),
  });

  cleanup.push(() => mcp.close());

  return { mcp, tokens, route, finished };
};

export type OpenAgentMcp = ReturnType<typeof openAgentMcp>;

export const serve = ({ route }: OpenAgentMcp) => {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => route.fetch(request, { address: '127.0.0.1' }),
  });

  cleanup.push(() => server.stop(true));

  return new URL(`http://127.0.0.1:${server.port}${AGENT_MCP_PATH}`);
};

export const connect = async (url: URL, token: string, options: ClientOptions = {}) => {
  const client = new Client(
    { name: 'test', version: '1' },
    { versionNegotiation: { mode: 'auto' }, ...options },
  );

  await client.connect(
    new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { authorization: `Bearer ${token}` } },
    }),
  );
  cleanup.push(() => client.close());

  return client;
};
