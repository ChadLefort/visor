import { afterEach, expect, test } from 'bun:test';

import { requestResult } from './session-client';
import { holdLspClient, stopLspServer } from './sessions';

class Source {
  static current: Source;
  closed = false;
  listeners = new Map<string, (event: { data: string }) => void>();

  constructor() {
    Source.current = this;
  }

  addEventListener(name: string, listener: (event: { data: string }) => void) {
    this.listeners.set(name, listener);
  }

  emit(name: string, value: unknown) {
    this.listeners.get(name)?.({ data: JSON.stringify(value) });
  }

  close() {
    this.closed = true;
  }
}

const realSource = globalThis.EventSource;
const realFetch = globalThis.fetch;

afterEach(() => {
  stopLspServer('/repo', 'typescript');

  globalThis.EventSource = realSource;
  globalThis.fetch = realFetch;
});

const open = (onEnd: () => void) => {
  globalThis.EventSource = Source as unknown as typeof EventSource;

  const held = holdLspClient('/repo', onEnd, 'typescript');

  Source.current.emit('session', { id: 'test-session', provider: 'typescript' });

  return held;
};

test('a refused document request settles alone while the next document keeps working', async () => {
  let ended = false;
  const sent: { id?: string | number; method: string }[] = [];

  globalThis.fetch = (async (_path: unknown, options: RequestInit) => {
    const message = JSON.parse(
      JSON.parse(typeof options.body === 'string' ? options.body : '').message,
    );

    sent.push(message);

    if (message.method === 'textDocument/diagnostic') {
      return Response.json({ error: 'File removed' }, { status: 400 });
    }

    if (message.id !== undefined) {
      Source.current.emit(
        'message',
        JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result:
            message.method === 'initialize'
              ? { capabilities: { diagnosticProvider: {}, hoverProvider: true } }
              : { contents: 'Still working' },
        }),
      );
    }

    return Response.json({ ok: true });
  }) as unknown as typeof fetch;

  const transport = open(() => {
    ended = true;
  });

  await transport.ready;

  const client = transport.client;

  await client.initializing;

  const removed = requestResult(
    client,
    'textDocument/diagnostic',
    {
      textDocument: { uri: 'file:///repo/removed.ts' },
    },
    { timeout: 100 },
  );

  const healthy = requestResult(
    client,
    'textDocument/hover',
    {
      textDocument: { uri: 'file:///repo/healthy.ts' },
    },
    { timeout: 100 },
  );

  expect(await removed).toMatchObject({
    ok: false,
    error: { kind: 'other', message: 'File removed' },
  });
  expect(await healthy).toEqual({ ok: true, value: { contents: 'Still working' } });
  expect(sent.some(({ method }) => method === 'textDocument/hover')).toBe(true);
  expect(ended).toBe(false);
  expect(Source.current.closed).toBe(false);
  client.disconnect();
});

test('a refused notification leaves queued requests running', async () => {
  let ended = false;
  const sent: string[] = [];

  globalThis.fetch = (async (_path: unknown, options: RequestInit) => {
    const { id, method } = JSON.parse(
      JSON.parse(typeof options.body === 'string' ? options.body : '').message,
    );

    sent.push(method);

    if (method === 'textDocument/didChange') {
      return Response.json({ error: 'File removed' }, { status: 400 });
    }

    if (id !== undefined) {
      Source.current.emit(
        'message',
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: method === 'initialize' ? { capabilities: { hoverProvider: true } } : 'Healthy',
        }),
      );
    }

    return Response.json({ ok: true });
  }) as unknown as typeof fetch;

  const held = open(() => {
    ended = true;
  });

  await held.ready;
  await held.client.initializing;
  held.client.notification('textDocument/didChange', {
    textDocument: { uri: 'file:///repo/removed.ts' },
  });
  expect(await held.client.request('textDocument/hover', {})).toBe('Healthy');
  expect(sent.slice(-2)).toEqual(['textDocument/didChange', 'textDocument/hover']);
  expect(ended).toBe(false);
});

test('a failed HTTP session still ends the transport', async () => {
  const ended = Promise.withResolvers<void>();

  globalThis.fetch = (async () =>
    Response.json({ error: 'Session gone' }, { status: 404 })) as unknown as typeof fetch;

  open(ended.resolve);
  await ended.promise;
  expect(Source.current.closed).toBe(true);
});

test('ending a transport aborts its outstanding HTTP write', async () => {
  const aborted = Promise.withResolvers<void>();
  const sending = Promise.withResolvers<void>();

  globalThis.fetch = (async (_path: unknown, options: RequestInit) => {
    options.signal?.addEventListener('abort', () => aborted.resolve(), { once: true });
    sending.resolve();

    return new Promise<Response>((_resolve, reject) => {
      options.signal?.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
    });
  }) as unknown as typeof fetch;

  open(() => {});
  await sending.promise;
  stopLspServer('/repo', 'typescript');
  await aborted.promise;
  expect(Source.current.closed).toBe(true);
});
