import { expect, it } from 'bun:test';

import { relayMcp } from './bridge';

const lines = (...values: string[]) =>
  (async function* () {
    for (const value of values) yield new TextEncoder().encode(value);
  })();

it('sends each line with the token and writes the answers, leaving notifications unanswered', async () => {
  const seen: { body: string; authorization: string | null }[] = [];
  const written: string[] = [];

  await relayMcp({
    url: 'http://127.0.0.1:1/mcp/agent',
    token: 'secret',
    input: lines(
      '{"jsonrpc":"2.0","id":1,"method":"ping"}\n{"jsonrpc":"2.0","meth',
      'od":"notify"}\n',
    ),
    write: (line) => written.push(line),
    fetch: (async (_url: string, init: RequestInit) => {
      const body = String(init.body);

      seen.push({ body, authorization: new Headers(init.headers).get('authorization') });

      return body.includes('"id"')
        ? new Response('{"jsonrpc":"2.0","id":1,"result":{}}')
        : new Response(null, { status: 202 });
    }) as unknown as typeof fetch,
  });

  expect(seen.map((item) => item.authorization)).toEqual(['Bearer secret', 'Bearer secret']);
  expect(written).toEqual(['{"jsonrpc":"2.0","id":1,"result":{}}']);
});

it('answers a request as an error when the backend can not be reached', async () => {
  const written: string[] = [];

  await relayMcp({
    url: 'http://127.0.0.1:1/mcp/agent',
    token: 'secret',
    input: lines('{"jsonrpc":"2.0","id":7,"method":"tools/list"}\n'),
    write: (line) => written.push(line),
    fetch: (async () => {
      throw new Error('connection refused');
    }) as unknown as typeof fetch,
  });

  expect(JSON.parse(written[0] ?? '')).toMatchObject({
    id: 7,
    error: { message: 'connection refused' },
  });
});
