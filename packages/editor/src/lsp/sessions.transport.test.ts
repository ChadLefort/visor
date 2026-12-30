import { afterEach, expect, test } from 'bun:test';

import { FakeEventSource, fakeStreams } from '../testing/event-source.fixture';
import { answerPosts } from './lsp-backend.fixture';
import { requestResult } from './session-client';
import { holdLspClient, stopLspServer } from './sessions';

afterEach(() => stopLspServer('/repo', 'typescript'));

fakeStreams();

const open = (onEnd: () => void) => {
  const held = holdLspClient('/repo', onEnd, 'typescript');

  FakeEventSource.opened[0]?.emit('session', { id: 'test-session', provider: 'typescript' });

  return held;
};

test('a refused document request settles alone while the next document keeps working', async () => {
  let ended = false;

  const sent = answerPosts(({ method }) => {
    if (method === 'textDocument/diagnostic') {
      return Response.json({ error: 'File removed' }, { status: 400 });
    }

    return method === 'initialize'
      ? { capabilities: { diagnosticProvider: {}, hoverProvider: true } }
      : { contents: 'Still working' };
  });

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
  expect(FakeEventSource.opened[0]?.closed).toBe(false);
  client.disconnect();
});

test('a refused notification leaves queued requests running', async () => {
  let ended = false;

  const sent = answerPosts(({ method }) => {
    if (method === 'textDocument/didChange') {
      return Response.json({ error: 'File removed' }, { status: 400 });
    }

    return method === 'initialize' ? { capabilities: { hoverProvider: true } } : 'Healthy';
  });

  const held = open(() => {
    ended = true;
  });

  await held.ready;
  await held.client.initializing;
  held.client.notification('textDocument/didChange', {
    textDocument: { uri: 'file:///repo/removed.ts' },
  });
  expect(await held.client.request('textDocument/hover', {})).toBe('Healthy');
  expect(sent.slice(-2).map(({ method }) => method)).toEqual([
    'textDocument/didChange',
    'textDocument/hover',
  ]);
  expect(ended).toBe(false);
});

test('a failed HTTP session still ends the transport', async () => {
  const ended = Promise.withResolvers<void>();

  answerPosts(() => Response.json({ error: 'Session gone' }, { status: 404 }));

  open(ended.resolve);
  await ended.promise;
  expect(FakeEventSource.opened[0]?.closed).toBe(true);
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
  expect(FakeEventSource.opened[0]?.closed).toBe(true);
});
