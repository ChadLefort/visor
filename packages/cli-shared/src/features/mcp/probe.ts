import * as z from 'zod/mini';

const ListedSchema = z.object({ result: z.object({ tools: z.array(z.unknown()) }) });

// The endpoint answers one request as JSON or as a one-event stream.
const message = (text: string) =>
  text
    .split('\n')
    .find((line) => line.startsWith('data:'))
    ?.slice(5) ?? text;

/** How many tools a token gets from Visor's endpoint, or undefined when it is refused. */
export const probeToken = async (endpoint: string, token: string) => {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    signal: AbortSignal.timeout(10_000),
  });

  if (response.status === 401) return undefined;

  const listed = ListedSchema.safeParse(JSON.parse(message(await response.text())));

  if (!listed.success) throw new Error(`Visor's MCP endpoint answered ${response.status}.`);

  return listed.data.result.tools.length;
};
