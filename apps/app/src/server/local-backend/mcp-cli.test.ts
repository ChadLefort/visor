import { expect, it } from 'bun:test';

import type { McpClient } from '@visor/shared/tools/agent-mcp';

import { runMcpCommand } from './mcp-cli';

const CLIENT: McpClient = {
  id: 'client-1',
  name: 'glados',
  tier: 'read',
  createdAt: Date.UTC(2026, 10, 2),
};

const statusOf = async (answer: number, clients: McpClient[]) => {
  using server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response(null, { status: answer }),
  });

  const lines: string[] = [];

  await runMcpCommand(
    {
      origin: server.url.origin,
      mcpClients: async () => clients,
      createMcpClient: async () => {
        throw new Error('Status creates no client.');
      },
      revokeMcpClient: async () => false,
    },
    { action: 'status' },
    false,
    (line) => lines.push(line),
  );

  return lines.join('\n').replaceAll(server.url.origin, 'http://visor');
};

it('says the endpoint answers and lists each client', async () => {
  expect(await statusOf(401, [CLIENT])).toBe(
    [
      "Visor's MCP endpoint: http://visor/api/mcp",
      'It answers, and asks every caller for a token.',
      'Clients:',
      '  glados  read  created 2026-11-02  never used',
    ].join('\n'),
  );
});

it('says when the endpoint lets callers in without a token', async () => {
  expect(await statusOf(200, [])).toBe(
    [
      "Visor's MCP endpoint: http://visor/api/mcp",
      'It did not answer as expected. Check the backend log.',
      'No MCP clients.',
    ].join('\n'),
  );
});
