import { isJsonRpcRequest, JSON_RPC_ERROR_CODES } from '@earendil-works/pi-mcp';
import type { JsonRpcResponse } from '@earendil-works/pi-mcp';
import * as z from 'zod/mini';

// oxlint-disable-next-line visor/comments -- MCP stdio transport framing
// The demo's working MCP server: newline-delimited JSON-RPC on stdin and stdout, as MCP's stdio
// transport speaks it. It exits when Visor closes its stdin.
const TOOLS = [
  {
    name: 'find_chamber',
    description: 'Find a test chamber by its number.',
    inputSchema: { type: 'object', properties: { number: { type: 'number' } } },
  },
  {
    name: 'safety_notes',
    description: "Read a test chamber's safety notes.",
    inputSchema: { type: 'object', properties: { number: { type: 'number' } } },
  },
];

const InitializeSchema = z.object({ protocolVersion: z.string() });

const result = (method: string, params: unknown) => {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: z.parse(InitializeSchema, params).protocolVersion,
        capabilities: { tools: {} },
        serverInfo: { name: 'chamber-docs', version: '1.0.0' },
      };
    case 'tools/list':
      return { tools: TOOLS };
    case 'tools/call':
      return { content: [{ type: 'text', text: 'Chamber 09: turrets calibrated, cake pending.' }] };
    case 'ping':
      return {};
  }
};

for await (const line of console) {
  const message: unknown = line ? JSON.parse(line) : undefined;

  // oxlint-disable-next-line visor/comments -- JSON-RPC notifications get no response
  // A blank line or a notification wants no answer.
  if (!isJsonRpcRequest(message)) continue;

  const { id, method, params } = message;
  const answer = result(method, params);

  const response: JsonRpcResponse = answer
    ? { jsonrpc: '2.0', id, result: answer }
    : {
        jsonrpc: '2.0',
        id,
        error: { code: JSON_RPC_ERROR_CODES.methodNotFound, message: `No method ${method}.` },
      };

  process.stdout.write(`${JSON.stringify(response)}\n`);
}
