import { expect, test } from 'bun:test';

import type { Transport } from '@codemirror/lsp-client';

import { requestResult, SessionClient } from './session-client';

const connected = (capabilities: object = {}, initialize = true) => {
  const sent: { id?: number | string; method?: string; params?: unknown }[] = [];
  const handlers = new Set<(message: string) => void>();

  const transport: Transport = {
    send: (message) => {
      sent.push(JSON.parse(message));
    },
    subscribe: (handler) => {
      handlers.add(handler);
    },
    unsubscribe: (handler) => {
      handlers.delete(handler);
    },
  };

  const receive = (message: object) => {
    for (const handler of handlers) handler(JSON.stringify({ jsonrpc: '2.0', ...message }));
  };

  const client = new SessionClient({ rootUri: 'file:///repo' }, 'standard').connect(transport);
  const initializeRequest = sent[0];
  const ready = () => receive({ id: initializeRequest?.id, result: { capabilities } });

  if (initialize) ready();

  return { client, sent, receive, ready };
};

test('initializes before sending a document request and preserves an empty response', async () => {
  const { client, sent, receive } = connected({ hoverProvider: true });

  const reply = client.request('textDocument/hover', {
    textDocument: { uri: 'file:///repo/a.ts' },
  });

  await client.initializing;
  await Promise.resolve();
  expect(sent.map(({ method }) => method)).toEqual([
    'initialize',
    'initialized',
    'textDocument/hover',
  ]);
  receive({ id: sent.at(-1)?.id, result: null });
  expect(await reply).toBeNull();
});

test('keeps a server rejection distinct from a successful empty list', async () => {
  const { client, sent, receive } = connected({ referencesProvider: true });

  await client.initializing;

  const empty = client.request('textDocument/references', {});

  await Promise.resolve();
  receive({ id: sent.at(-1)?.id, result: [] });
  expect(await empty).toEqual([]);

  const failed = client.request('textDocument/references', {});

  const rejection = failed.then(
    () => undefined,
    (error: unknown) => error,
  );

  await Promise.resolve();
  receive({ id: sent.at(-1)?.id, error: { code: -32_603, message: 'Index unavailable' } });
  expect(await rejection).toMatchObject({ message: 'Index unavailable' });
});

test('opens and closes documents in order', async () => {
  const { client, sent } = connected({ textDocumentSync: 1 });

  await client.initializing;
  client.notification('textDocument/didOpen', {
    textDocument: {
      uri: 'file:///repo/a.ts',
      languageId: 'typescript',
      version: 1,
      text: 'const a = 1',
    },
  });
  client.didClose('file:///repo/a.ts');
  await Promise.resolve();
  expect(sent.slice(-2).map(({ method }) => method)).toEqual([
    'textDocument/didOpen',
    'textDocument/didClose',
  ]);
});

test('stopping settles requests waiting for initialization and those already sent', async () => {
  for (const initialize of [false, true]) {
    const { client } = connected({ hoverProvider: true }, initialize);
    const result = requestResult(client, 'textDocument/hover', {});
    const initialized = client.initializing.catch((error: unknown) => error);

    await Promise.resolve();
    client.disconnect();
    expect(await result).toMatchObject({ ok: false, error: { kind: 'other' } });
    expect(client.connected).toBe(false);

    if (!initialize) expect(await initialized).toMatchObject({ kind: 'other' });
  }
});

test('a deadline cancels the wire request and a late response cannot revive it', async () => {
  const { client, sent, receive } = connected({ hoverProvider: true });
  const result = requestResult(client, 'textDocument/hover', {}, { timeout: 5 });

  expect(await result).toMatchObject({ ok: false, error: { kind: 'other' } });

  const request = sent.find(({ method }) => method === 'textDocument/hover');

  expect(sent.at(-1)).toMatchObject({ method: '$/cancelRequest', params: { id: request?.id } });
  receive({ id: request?.id, result: null });
  client.disconnect();
});

for (const code of [-32_800, -32_801, -32_802]) {
  test(`a server error ${code} is a cancellation`, async () => {
    const { client, sent, receive } = connected({ hoverProvider: true });

    await client.initializing;

    const result = requestResult(client, 'textDocument/hover', {});

    await Promise.resolve();
    receive({ id: sent.at(-1)?.id, error: { code, message: 'Content modified' } });
    expect(await result).toMatchObject({ ok: false, error: { kind: 'cancelled' } });
    client.disconnect();
  });
}

test('a deadline includes initialization and never sends an expired request', async () => {
  const { client, sent, ready } = connected({ hoverProvider: true }, false);

  expect(await requestResult(client, 'textDocument/hover', {}, { timeout: 5 })).toMatchObject({
    ok: false,
    error: { kind: 'other' },
  });
  ready();
  await client.initializing;
  await Promise.resolve();
  expect(sent.map(({ method }) => method)).toEqual(['initialize', 'initialized']);
  client.disconnect();
});

test('cancellation and document close settle requests, including before initialization', async () => {
  const { client, ready, sent } = connected({ hoverProvider: true }, false);
  const pending = {};
  const cancelled = requestResult(client, 'textDocument/hover', pending);

  client.cancelRequest(pending);
  expect(await cancelled).toMatchObject({ ok: false, error: { kind: 'cancelled' } });
  ready();
  await client.initializing;

  const params = { textDocument: { uri: 'file:///repo/a.ts' } };
  const closed = requestResult(client, 'textDocument/hover', params);

  await Promise.resolve();
  client.didClose(params.textDocument.uri);
  expect(await closed).toMatchObject({ ok: false, error: { kind: 'cancelled' } });
  expect(sent.filter(({ method }) => method === 'textDocument/hover')).toHaveLength(1);
  client.disconnect();
});

test('unsupported operations never go to the server', async () => {
  const { client, sent, receive } = connected({ hoverProvider: true });

  expect(await requestResult(client, 'textDocument/references', {})).toMatchObject({
    ok: false,
    error: { kind: 'unsupported' },
  });
  expect(sent.some(({ method }) => method === 'textDocument/references')).toBe(false);

  const failed = requestResult(client, 'textDocument/hover', {});

  await Promise.resolve();
  receive({ id: sent.at(-1)?.id, error: { message: 'Index unavailable' } });
  expect(await failed).toMatchObject({ ok: false, error: { message: 'Index unavailable' } });
  client.disconnect();
});
