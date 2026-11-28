import { afterEach, expect, it } from 'bun:test';

import { probeToken } from './probe';

let server: ReturnType<typeof Bun.serve> | undefined;

afterEach(async () => {
  await server?.stop(true);
});

// Answers as Visor's endpoint does: a stream to a known token, 401 to any other.
const endpoint = () => {
  server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      if (request.headers.get('authorization') !== 'Bearer vmcp_good')
        return Response.json({ error: 'no' }, { status: 401 });

      const { id, method } = (await request.json()) as { id: number; method: string };
      const result = { tools: method === 'tools/list' ? [{ name: 'a' }, { name: 'b' }] : [] };

      return new Response(
        `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, result })}\n\n`,
        {
          headers: { 'content-type': 'text/event-stream' },
        },
      );
    },
  });

  return `http://127.0.0.1:${server.port}/api/mcp`;
};

it('counts the tools a token gets, and says when the token is refused', async () => {
  const url = endpoint();

  expect(await probeToken(url, 'vmcp_good')).toBe(2);
  expect(await probeToken(url, 'vmcp_revoked')).toBeUndefined();
});
