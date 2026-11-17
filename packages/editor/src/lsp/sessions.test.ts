import { afterEach, expect, jest, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { NO_SERVER } from '../tab-commands';
import { requestResult } from './session-client';
import { holdLspClient, stopLspServer } from './sessions';
import { explainNoServer } from './status';

type Listener = (event: { data: string }) => void;

class FakeEventSource {
  static opened: FakeEventSource[] = [];
  closed = false;
  listeners = new Map<string, Listener>();

  constructor() {
    FakeEventSource.opened.push(this);
  }

  addEventListener(name: string, listener: Listener) {
    this.listeners.set(name, listener);
  }

  emit(name: string, value: unknown = '') {
    this.listeners.get(name)?.({ data: JSON.stringify(value) });
  }

  close() {
    this.closed = true;
  }
}

const realFetch = globalThis.fetch;
const realEventSource = globalThis.EventSource;

const fakeServers = () => {
  jest.useFakeTimers();
  globalThis.fetch = (async () => Response.json({ ok: true })) as unknown as typeof fetch;
  FakeEventSource.opened = [];
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
};

afterEach(() => {
  globalThis.fetch = realFetch;
  globalThis.EventSource = realEventSource;
  jest.useRealTimers();
});

const noop = () => {};
const MINUTES = 60_000;

test('a server outlasts tab switches, and stops once nothing has used it for a while', () => {
  fakeServers();

  const first = holdLspClient('/idle', noop, 'typescript');
  const [source] = FakeEventSource.opened;

  source?.emit('session');

  first.release();
  jest.advanceTimersByTime(MINUTES / 2);

  // Back before it stopped: the same one, and the wait starts over.
  const second = holdLspClient('/idle', () => {}, 'typescript');

  expect(FakeEventSource.opened).toHaveLength(1);
  jest.advanceTimersByTime(10 * MINUTES);
  expect(source?.closed).toBe(false);

  const third = holdLspClient('/idle', () => {}, 'typescript');

  second.release();
  jest.advanceTimersByTime(10 * MINUTES);
  expect(source?.closed).toBe(false);

  third.release();
  jest.advanceTimersByTime(10 * MINUTES);
  expect(source?.closed).toBe(true);

  holdLspClient('/idle', noop, 'typescript').release();
  expect(FakeEventSource.opened).toHaveLength(2);
  FakeEventSource.opened[1]?.emit('error');
});

test('files using a server hear when it stops, and the next one starts another', () => {
  fakeServers();

  let stopped = 0;

  holdLspClient('/stops', () => (stopped += 1), 'typescript');
  FakeEventSource.opened[0]?.emit('error');
  expect(stopped).toBe(1);

  const next = holdLspClient('/stops', noop, 'typescript');

  expect(FakeEventSource.opened).toHaveLength(2);
  next.release();
  FakeEventSource.opened[1]?.emit('error');
});

test('an old server’s idle timer leaves its replacement alone', () => {
  fakeServers();

  holdLspClient('/replaced', noop, 'typescript').release();
  FakeEventSource.opened[0]?.emit('error');

  const replacement = holdLspClient('/replaced', noop, 'typescript');

  FakeEventSource.opened[1]?.emit('session');

  jest.advanceTimersByTime(10 * MINUTES);
  holdLspClient('/replaced', () => {}, 'typescript');

  expect(FakeEventSource.opened).toHaveLength(2);
  expect(FakeEventSource.opened[1]?.closed).toBe(false);
  replacement.release();
  FakeEventSource.opened[1]?.emit('error');
});

test('each language has its own server, and the backend ending one reaches its files', () => {
  fakeServers();

  let stopped = 0;

  holdLspClient('/both', () => (stopped += 1), 'typescript');
  holdLspClient('/both', noop, 'css');

  expect(FakeEventSource.opened).toHaveLength(2);
  expect(stopped).toBe(0);

  // How making room looks from here: its stream just ends.
  FakeEventSource.opened[0]?.emit('error');
  expect(stopped).toBe(1);
  expect(FakeEventSource.opened[1]?.closed).toBe(false);
  FakeEventSource.opened[1]?.emit('error');
});

test('a language with no server stays quiet until asked, then says why', () => {
  fakeServers();

  const reason = 'No Rust language server found. Install rust-analyzer.';

  const unavailable = (source: FakeEventSource | undefined, data: string) =>
    source?.listeners.get('unavailable')?.({ data });

  let stopped = 0;

  holdLspClient('/rust', () => (stopped += 1), 'rust');
  unavailable(FakeEventSource.opened[0], JSON.stringify({ reason }));

  expect(stopped).toBe(1);
  expect(FakeEventSource.opened[0]?.closed).toBe(true);
  expect(explainNoServer('src/main.rs', NO_SERVER)).toBe(reason);
  expect(explainNoServer('src/main.rs', 'Saved')).toBe('Saved');
  expect(explainNoServer('main.go', NO_SERVER)).toBe(NO_SERVER);
  expect(explainNoServer('README.md', NO_SERVER)).toBe(NO_SERVER);

  // Installed since: it asks again, and being answered clears the reason.
  holdLspClient('/rust', noop, 'rust');
  FakeEventSource.opened[1]?.emit('session');
  expect(explainNoServer('src/main.rs', NO_SERVER)).toBe(NO_SERVER);
  FakeEventSource.opened[1]?.emit('error');
});

test('a session that ends during startup never reconnects from its resolved transport', async () => {
  fakeServers();

  const held = holdLspClient('/startup-race', noop, 'typescript');
  const source = FakeEventSource.opened[0];

  source?.emit('session');
  source?.emit('error');
  expect(await held.ready).toBeUndefined();
  held.release();
});

test('negotiates background diagnostic refresh and acknowledges it across the session', async () => {
  const sent: {
    jsonrpc?: string;
    id?: string | number;
    method?: string;
    params?: { capabilities?: { workspace?: { diagnostics?: { refreshSupport?: boolean } } } };
    result?: unknown;
  }[] = [];

  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
  globalThis.fetch = (async (_path: unknown, options: RequestInit) => {
    const message = JSON.parse(JSON.parse(String(options.body)).message);

    sent.push(message);

    if (message.method === 'initialize')
      source?.emit(
        'message',
        JSON.stringify({
          jsonrpc: '2.0',
          id: message.id,
          result: { capabilities: { diagnosticProvider: {} } },
        }),
      );

    return Response.json({ ok: true });
  }) as unknown as typeof fetch;

  const held = holdLspClient('/background-refresh', noop, 'typescript');
  const source = FakeEventSource.opened.at(-1);
  let first = 0;
  let second = 0;

  held.client.watchDiagnostics(() => {
    first += 1;
  });
  held.client.watchDiagnostics(() => {
    second += 1;
  });
  source?.emit('session', 'refresh');

  try {
    await held.ready;
    await held.client.initializing;
    expect(
      sent.find(({ method }) => method === 'initialize')?.params?.capabilities?.workspace
        ?.diagnostics?.refreshSupport,
    ).toBe(true);

    source?.emit(
      'message',
      JSON.stringify({
        jsonrpc: '2.0',
        id: 'generated-dependency',
        method: 'workspace/diagnostic/refresh',
      }),
    );
    await eventually(() => sent.some(({ id }) => id === 'generated-dependency'), {
      message: 'The refresh was never acknowledged.',
    });
    expect([first, second]).toEqual([1, 1]);
    expect(sent.find(({ id }) => id === 'generated-dependency')).toEqual({
      jsonrpc: '2.0',
      id: 'generated-dependency',
      result: null,
    });
  } finally {
    held.release();
    stopLspServer('/background-refresh', 'typescript');
  }
});

test('negotiates the editor providers before gating their requests', async () => {
  globalThis.EventSource = FakeEventSource as unknown as typeof EventSource;
  globalThis.fetch = (async (_path: unknown, options: RequestInit) => {
    const message = JSON.parse(JSON.parse(String(options.body)).message);

    if (message.id !== undefined) {
      const text = message.params?.capabilities?.textDocument ?? {};
      const workspace = message.params?.capabilities?.workspace ?? {};

      const result =
        message.method === 'initialize'
          ? {
              capabilities: {
                documentHighlightProvider: Boolean(text.documentHighlight),
                inlayHintProvider: Boolean(text.inlayHint),
                callHierarchyProvider: Boolean(text.callHierarchy),
                selectionRangeProvider: Boolean(text.selectionRange),
                workspaceSymbolProvider: Boolean(workspace.symbol),
              },
            }
          : message.method;

      source?.emit('message', JSON.stringify({ jsonrpc: '2.0', id: message.id, result }));
    }

    return Response.json({ ok: true });
  }) as unknown as typeof fetch;

  const held = holdLspClient('/provider-negotiation', noop, 'typescript');
  const source = FakeEventSource.opened.at(-1);

  source?.emit('session', 'negotiated');

  try {
    await held.ready;

    const methods = [
      'textDocument/documentHighlight',
      'textDocument/inlayHint',
      'textDocument/prepareCallHierarchy',
      'callHierarchy/incomingCalls',
      'callHierarchy/outgoingCalls',
      'textDocument/selectionRange',
      'workspace/symbol',
    ];

    const replies = await Promise.all(
      methods.map((method) => requestResult(held.client, method, {})),
    );

    expect(replies).toEqual(methods.map((method) => ({ ok: true, value: method })));
  } finally {
    held.release();
    stopLspServer('/provider-negotiation', 'typescript');
  }
});
