import { afterEach, expect, test, vi } from 'bun:test';

import { IMAGE_REFS_HEADER, IMAGE_REFS_VALUE } from '@visor/shared/images/attachments';
import { MULTIPLEX_EVENTS, MULTIPLEX_STREAM_PATH } from '@visor/shared/streams/multiplex';
import { SSE_STALE_MS } from '@visor/shared/streams/transport';

import { createStreamMultiplexer, openEventSource, setEventSourceOpener } from './event-source';

class FakeParent extends EventTarget {
  static opened: FakeParent[] = [];
  readyState = 0;
  closed = false;

  constructor(readonly url: string) {
    super();
    FakeParent.opened.push(this);
  }

  emit(type: string, data?: unknown) {
    if (type === 'error' || type === 'open') {
      if (type === 'open') {
        this.readyState = 1;
      }

      this.dispatchEvent(new Event(type));

      return;
    }

    this.readyState = 1;
    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
  }

  failPermanently() {
    this.readyState = 2;
    this.dispatchEvent(new Event('error'));
  }

  close() {
    this.closed = true;
    this.readyState = 2;
  }
}

const flush = async (turns = 6) => {
  for (let index = 0; index < turns; index += 1) {
    await Promise.resolve();
  }
};

const savedEventSource = Reflect.get(globalThis, 'EventSource');
const savedWindow = Reflect.get(globalThis, 'window');
const savedDocument = Reflect.get(globalThis, 'document');
const savedFetch = globalThis.fetch;

const restoreGlobal = (key: string, value: unknown) => {
  if (value === undefined) Reflect.deleteProperty(globalThis, key);
  else Reflect.set(globalThis, key, value);
};

afterEach(() => {
  vi.useRealTimers();
  FakeParent.opened = [];
  setEventSourceOpener((path, init) => new EventSource(path, init));
  restoreGlobal('EventSource', savedEventSource);
  restoreGlobal('window', savedWindow);
  restoreGlobal('document', savedDocument);
  globalThis.fetch = savedFetch;
});

test('batches concurrent channels over one EventSource and closes only refused channels', async () => {
  const posts: { url: string; body: unknown }[] = [];

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (url, init) => {
      posts.push({ url, body: JSON.parse(typeof init?.body === 'string' ? init.body : '') });

      return Response.json({ ok: true });
    },
  });

  const first = mux.open('/api/events');
  const second = mux.open('/api/needs/events?timeZone=UTC');
  const canceled = mux.open('/api/push/notices');

  canceled.close();

  expect(FakeParent.opened).toHaveLength(1);
  expect(FakeParent.opened[0]?.url).toBe(MULTIPLEX_STREAM_PATH);
  expect(posts).toEqual([]);

  let firstOpened = 0;
  const secondMessages: string[] = [];

  first.addEventListener('open', () => {
    firstOpened += 1;
  });
  second.addEventListener('needs', (event) => {
    secondMessages.push(String(event.data));
  });

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();

  expect(posts).toEqual([
    {
      url: '/api/streams/session-1/open',
      body: {
        channels: [
          { id: '1', path: '/api/events' },
          { id: '2', path: '/api/needs/events?timeZone=UTC' },
        ],
      },
    },
  ]);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEvent, {
    id: '2',
    event: 'needs',
    data: '{"rows":[]}',
  });

  expect(first.readyState).toBe(1);
  expect(firstOpened).toBe(1);
  expect(second.readyState).toBe(1);
  expect(secondMessages).toEqual(['{"rows":[]}']);

  let secondErrors = 0;

  second.addEventListener('error', () => {
    secondErrors += 1;
  });
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEnd, { id: '2', reason: 'refused' });

  expect(second.readyState).toBe(2);
  expect(secondErrors).toBe(1);
  expect(first.readyState).toBe(1);
  expect(FakeParent.opened[0]?.closed).toBe(false);

  first.close();
  await flush();
  expect(FakeParent.opened[0]?.closed).toBe(true);
});

test('evicted or ended channel stays CONNECTING, backs off until data arrives, and recovers on reopen', async () => {
  vi.useFakeTimers();

  const posts: { url: string; body: unknown }[] = [];

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (url, init) => {
      posts.push({ url, body: JSON.parse(typeof init?.body === 'string' ? init.body : '') });

      return Response.json({ ok: true, rejected: [] });
    },
  });

  const terminal = mux.open('/api/terminals/home/events');
  const lsp = mux.open('/api/code/lsp/events?folder=%2Frepo&language=typescript');
  const events: string[] = [];

  terminal.addEventListener('open', () => events.push('open'));
  terminal.addEventListener('error', () => events.push(`error:${terminal.readyState}`));
  terminal.addEventListener('data', (event) => events.push(`data:${String(event.data)}`));
  lsp.addEventListener('error', () => lsp.close());

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '2' });
  posts.length = 0;

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEnd, { id: '2', reason: 'ended' });
  await flush();
  expect(lsp.readyState).toBe(2);
  expect(posts).toEqual([]);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEnd, { id: '1', reason: 'evicted' });
  expect(terminal.readyState).toBe(0);
  expect(FakeParent.opened[0]?.closed).toBe(false);

  vi.advanceTimersByTime(999);
  await flush();
  expect(posts).toEqual([]);

  vi.advanceTimersByTime(1);
  await flush();
  expect(posts).toHaveLength(1);
  expect(posts[0]).toEqual({
    url: '/api/streams/session-1/open',
    body: { channels: [{ id: '1', path: '/api/terminals/home/events' }] },
  });

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEvent, { id: '1', event: 'ping', data: '' });
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEnd, { id: '1', reason: 'ended' });

  vi.advanceTimersByTime(1999);
  await flush();
  expect(posts).toHaveLength(1);
  vi.advanceTimersByTime(1);
  await flush();
  expect(posts).toHaveLength(2);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEvent, {
    id: '1',
    event: 'data',
    data: '"replay"',
  });
  expect(terminal.readyState).toBe(1);
  expect(events.slice(-2)).toEqual(['open', 'data:"replay"']);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEnd, { id: '1', reason: 'evicted' });
  vi.advanceTimersByTime(3999);
  await flush();
  expect(posts).toHaveLength(2);

  vi.advanceTimersByTime(1);
  await flush();
  expect(posts).toHaveLength(3);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  vi.advanceTimersByTime(5000);
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.ping, '');
  vi.advanceTimersByTime(5000);
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.ping, '');
  vi.advanceTimersByTime(SSE_STALE_MS - 10_000);
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEvent, {
    id: '1',
    event: 'data',
    data: '"prompt>"',
  });
  expect(events.slice(-1)).toEqual(['data:"prompt>"']);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEnd, { id: '1', reason: 'evicted' });
  vi.advanceTimersByTime(1000);
  await flush();
  expect(posts).toHaveLength(4);

  mux.reset();
});

test('closes the replaced channel before opening a new one when reopened synchronously on the same tick', async () => {
  const posts: { url: string; body: unknown }[] = [];

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (url, init) => {
      posts.push({ url, body: JSON.parse(typeof init?.body === 'string' ? init.body : '') });

      return Response.json({ ok: true });
    },
  });

  const first = mux.open('/api/events');

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();
  posts.length = 0;

  first.close();

  const replacement = mux.open('/api/events');

  await flush();
  expect(FakeParent.opened).toHaveLength(1);
  expect(FakeParent.opened[0]?.closed).toBe(false);
  expect(posts).toEqual([
    { url: '/api/streams/session-1/close', body: { ids: ['1'] } },
    { url: '/api/streams/session-1/open', body: { channels: [{ id: '2', path: '/api/events' }] } },
  ]);

  replacement.close();
  await flush();
});

test('transient parent drop moves channels to CONNECTING, backs off, and reopens surviving channels', async () => {
  vi.useFakeTimers();

  const posts: { url: string; body: unknown }[] = [];

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (url, init) => {
      posts.push({ url, body: JSON.parse(typeof init?.body === 'string' ? init.body : '') });

      return Response.json({ ok: true });
    },
    staleMs: 6000,
  });

  const events: string[] = [];
  const terminal = mux.open('/api/terminals/home/events');
  const lsp = mux.open('/api/code/lsp/events?folder=%2Frepo&language=typescript');

  terminal.addEventListener('open', () => events.push('terminal:open'));
  terminal.addEventListener('error', () => events.push(`terminal:error:${terminal.readyState}`));
  terminal.addEventListener('data', (event) => events.push(`terminal:data:${String(event.data)}`));
  lsp.addEventListener('error', () => {
    events.push(`lsp:error:${lsp.readyState}`);
    lsp.close();
  });

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '2' });
  expect(terminal.readyState).toBe(1);
  posts.length = 0;

  FakeParent.opened[0]?.emit('error');
  expect(FakeParent.opened[0]?.closed).toBe(true);
  expect(terminal.readyState).toBe(0);
  expect(lsp.readyState).toBe(2);
  expect(events).toEqual(['terminal:open', 'terminal:error:0', 'lsp:error:0']);

  vi.advanceTimersByTime(999);
  expect(FakeParent.opened).toHaveLength(1);
  vi.advanceTimersByTime(1);
  expect(FakeParent.opened).toHaveLength(2);

  FakeParent.opened[1]?.emit('error');
  vi.advanceTimersByTime(1999);
  expect(FakeParent.opened).toHaveLength(2);
  vi.advanceTimersByTime(1);
  expect(FakeParent.opened).toHaveLength(3);

  FakeParent.opened[2]?.emit(MULTIPLEX_EVENTS.session, 'session-3');
  await flush();
  expect(posts).toEqual([
    {
      url: '/api/streams/session-3/open',
      body: { channels: [{ id: '1', path: '/api/terminals/home/events' }] },
    },
  ]);

  FakeParent.opened[2]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  FakeParent.opened[2]?.emit(MULTIPLEX_EVENTS.channelEvent, {
    id: '1',
    event: 'data',
    data: '"reconnected"',
  });

  expect(terminal.readyState).toBe(1);
  expect(events.slice(-2)).toEqual(['terminal:open', 'terminal:data:"reconnected"']);

  vi.advanceTimersByTime(4000);
  FakeParent.opened[2]?.emit(MULTIPLEX_EVENTS.ping, '');
  vi.advanceTimersByTime(4000);
  expect(terminal.readyState).toBe(1);

  vi.advanceTimersByTime(4000);
  expect(terminal.readyState).toBe(0);
  expect(FakeParent.opened[2]?.closed).toBe(true);

  vi.advanceTimersByTime(1000);
  expect(FakeParent.opened).toHaveLength(4);

  mux.reset();
});

test('online and visible visibilitychange events wake pending reconnects and catch stale parents', () => {
  vi.useFakeTimers();

  const fakeWindow = new EventTarget();
  const fakeDocument = Object.assign(new EventTarget(), { visibilityState: 'hidden' });

  Reflect.set(globalThis, 'window', fakeWindow);
  Reflect.set(globalThis, 'document', fakeDocument);

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async () => Response.json({ ok: true }),
    staleMs: 6000,
  });

  const channel = mux.open('/api/events');

  FakeParent.opened[0]?.emit('error');
  fakeWindow.dispatchEvent(new Event('online'));
  expect(FakeParent.opened).toHaveLength(1);

  fakeDocument.visibilityState = 'visible';
  fakeWindow.dispatchEvent(new Event('online'));
  expect(FakeParent.opened).toHaveLength(2);

  FakeParent.opened[1]?.emit('error');
  fakeDocument.visibilityState = 'hidden';
  fakeDocument.dispatchEvent(new Event('visibilitychange'));
  expect(FakeParent.opened).toHaveLength(2);

  fakeDocument.visibilityState = 'visible';
  fakeDocument.dispatchEvent(new Event('visibilitychange'));
  expect(FakeParent.opened).toHaveLength(3);

  FakeParent.opened[2]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  expect(channel.readyState).toBe(1);

  fakeDocument.visibilityState = 'hidden';
  vi.advanceTimersByTime(10_000);
  expect(channel.readyState).toBe(1);

  fakeDocument.visibilityState = 'visible';
  fakeDocument.dispatchEvent(new Event('visibilitychange'));
  expect(channel.readyState).toBe(0);
  expect(FakeParent.opened[2]?.closed).toBe(true);

  mux.reset();
});

test('permanent parent failure and 401 auth errors close channels without reconnecting', async () => {
  vi.useFakeTimers();

  let status = 200;

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async () => Response.json({ ok: status === 200 }, { status }),
  });

  const first = mux.open('/api/events');
  const states: number[] = [];

  first.addEventListener('error', () => states.push(first.readyState));
  FakeParent.opened[0]?.failPermanently();

  expect(first.readyState).toBe(2);
  expect(states).toEqual([2]);
  vi.advanceTimersByTime(5000);
  expect(FakeParent.opened).toHaveLength(1);

  status = 401;

  const second = mux.open('/api/events');
  let secondErrorState = -1;

  second.addEventListener('error', () => {
    secondErrorState = second.readyState;
  });
  FakeParent.opened[1]?.emit(MULTIPLEX_EVENTS.session, 'session-2');
  await flush();

  expect(second.readyState).toBe(2);
  expect(secondErrorState).toBe(2);
  expect(FakeParent.opened[1]?.closed).toBe(true);
  vi.advanceTimersByTime(5000);
  expect(FakeParent.opened).toHaveLength(2);
});

test('503 or network error on open keeps the batch CONNECTING, backs off, and leaves siblings alive', async () => {
  vi.useFakeTimers();

  let mode: 'ok' | 'busy' | 'throw' = 'ok';
  const openBatches: unknown[] = [];

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (_url, init) => {
      openBatches.push(JSON.parse(typeof init?.body === 'string' ? init.body : ''));

      if (mode === 'busy') {
        return Response.json({ error: 'Busy' }, { status: 503 });
      }

      if (mode === 'throw') {
        throw new TypeError('Failed to fetch');
      }

      return Response.json({ ok: true, rejected: [] });
    },
  });

  const healthy = mux.open('/api/events');
  let healthyErrors = 0;
  const received: string[] = [];

  healthy.addEventListener('error', () => {
    healthyErrors += 1;
  });
  healthy.addEventListener('dashboard', (event) => received.push(String(event.data)));

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });

  mode = 'busy';

  const terminal = mux.open('/api/terminals/home/events');
  const terminalErrors: number[] = [];

  terminal.addEventListener('error', () => terminalErrors.push(terminal.readyState));
  await flush();

  expect(terminal.readyState).toBe(0);
  expect(terminalErrors).toEqual([0]);
  expect(healthy.readyState).toBe(1);
  expect(healthyErrors).toBe(0);
  expect(FakeParent.opened[0]?.closed).toBe(false);

  mode = 'throw';
  vi.advanceTimersByTime(1000);
  await flush();

  expect(terminal.readyState).toBe(0);
  expect(terminalErrors).toEqual([0, 0]);
  expect(healthy.readyState).toBe(1);
  expect(FakeParent.opened[0]?.closed).toBe(false);

  mode = 'ok';
  vi.advanceTimersByTime(1999);
  await flush();
  expect(openBatches).toHaveLength(3);

  vi.advanceTimersByTime(1);
  await flush();
  expect(openBatches).toHaveLength(4);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '2' });
  expect(terminal.readyState).toBe(1);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEvent, {
    id: '1',
    event: 'dashboard',
    data: '{"stillAlive":true}',
  });
  expect(received).toEqual(['{"stillAlive":true}']);

  mux.reset();
});

test('503 or network error on close keeps the parent and sibling channel alive', async () => {
  let failMode: 'busy' | 'throw' = 'busy';

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (url) => {
      if (url.endsWith('/close')) {
        if (failMode === 'throw') {
          throw new TypeError('Failed to fetch');
        }

        return Response.json({ error: 'Busy' }, { status: 503 });
      }

      return Response.json({ ok: true, rejected: [] });
    },
  });

  const keep = mux.open('/api/events');
  const first = mux.open('/api/push/notices');
  const second = mux.open('/api/needs/events');

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });

  first.close();
  await flush();
  expect(keep.readyState).toBe(1);
  expect(FakeParent.opened[0]?.closed).toBe(false);

  failMode = 'throw';
  second.close();
  await flush();
  expect(keep.readyState).toBe(1);
  expect(FakeParent.opened[0]?.closed).toBe(false);

  mux.reset();
});

test('per-channel rejection in an open batch fails only the rejected channel', async () => {
  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async () =>
      Response.json({
        ok: true,
        rejected: [{ id: '1', reason: 'invalid' }],
      }),
  });

  const bad = mux.open('/api/settings');
  const good = mux.open('/api/events');
  let badErrors = 0;
  let goodErrors = 0;
  const received: string[] = [];

  bad.addEventListener('error', () => {
    badErrors += 1;
  });
  good.addEventListener('error', () => {
    goodErrors += 1;
  });
  good.addEventListener('dashboard', (event) => received.push(String(event.data)));

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();

  expect(bad.readyState).toBe(2);
  expect(badErrors).toBe(1);
  expect(good.readyState).toBe(0);
  expect(goodErrors).toBe(0);
  expect(FakeParent.opened[0]?.closed).toBe(false);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEvent, {
    id: '2',
    event: 'dashboard',
    data: '{"ok":true}',
  });
  expect(good.readyState).toBe(1);
  expect(received).toEqual(['{"ok":true}']);

  mux.reset();
});

test('a throwing error listener in a control batch reconnects the parent instead of stalling the queue', async () => {
  vi.useFakeTimers();

  const posts: { url: string; body: unknown }[] = [];
  let rejectFirst = true;

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (url, init) => {
      posts.push({ url, body: JSON.parse(typeof init?.body === 'string' ? init.body : '') });

      if (rejectFirst) {
        rejectFirst = false;

        return Response.json({ ok: true, rejected: [{ id: '1', reason: 'invalid' }] });
      }

      return Response.json({ ok: true, rejected: [] });
    },
  });

  const bad = mux.open('/api/settings');
  const sibling = mux.open('/api/events');

  bad.addEventListener('error', () => {
    throw new Error('listener boom');
  });

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();

  expect(FakeParent.opened[0]?.closed).toBe(true);
  expect(bad.readyState).toBe(2);
  expect(sibling.readyState).toBe(0);

  vi.advanceTimersByTime(1000);
  expect(FakeParent.opened).toHaveLength(2);
  FakeParent.opened[1]?.emit(MULTIPLEX_EVENTS.session, 'session-2');
  await flush();

  const added = mux.open('/api/push/notices');

  await flush();
  expect(posts.slice(1)).toEqual([
    { url: '/api/streams/session-2/open', body: { channels: [{ id: '2', path: '/api/events' }] } },
    {
      url: '/api/streams/session-2/open',
      body: { channels: [{ id: '3', path: '/api/push/notices' }] },
    },
  ]);

  FakeParent.opened[1]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '3' });
  expect(added.readyState).toBe(1);

  mux.reset();
});

test('channel-open cancels pending open retry after a failed POST and duplicate channel-open re-emits open', async () => {
  vi.useFakeTimers();

  let openCalls = 0;
  let rejectInFlight: ((error: Error) => void) | undefined;

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async () => {
      openCalls += 1;

      if (openCalls === 1) {
        return Response.json({ error: 'Busy' }, { status: 503 });
      }

      return new Promise<Response>((_resolve, reject) => {
        rejectInFlight = reject;
      });
    },
  });

  const first = mux.open('/api/terminals/home/events');
  let firstOpens = 0;

  first.addEventListener('open', () => {
    firstOpens += 1;
  });

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();
  expect(openCalls).toBe(1);
  expect(first.readyState).toBe(0);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  expect(first.readyState).toBe(1);
  expect(firstOpens).toBe(1);

  vi.advanceTimersByTime(5000);
  await flush();
  expect(openCalls).toBe(1);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  expect(firstOpens).toBe(2);

  const second = mux.open('/api/events');
  let secondOpens = 0;

  second.addEventListener('open', () => {
    secondOpens += 1;
  });
  await flush();
  expect(openCalls).toBe(2);

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '2' });
  expect(second.readyState).toBe(1);
  expect(secondOpens).toBe(1);

  rejectInFlight?.(new TypeError('Failed to fetch'));
  await flush();
  expect(second.readyState).toBe(1);

  vi.advanceTimersByTime(5000);
  await flush();
  expect(openCalls).toBe(2);

  mux.reset();
});

test('410 on a control request reconnects the parent instead of closing channels permanently', async () => {
  vi.useFakeTimers();

  let calls = 0;

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async () => {
      calls += 1;

      if (calls === 2) {
        return Response.json({ error: 'Gone' }, { status: 410 });
      }

      return Response.json({ ok: true, rejected: [] });
    },
  });

  const first = mux.open('/api/events');

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });

  const second = mux.open('/api/push/notices');

  await flush();
  expect(FakeParent.opened[0]?.closed).toBe(true);
  expect(first.readyState).toBe(0);
  expect(second.readyState).toBe(0);

  vi.advanceTimersByTime(1000);
  expect(FakeParent.opened).toHaveLength(2);
  FakeParent.opened[1]?.emit(MULTIPLEX_EVENTS.session, 'session-2');
  await flush();

  FakeParent.opened[1]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  FakeParent.opened[1]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '2' });
  expect(first.readyState).toBe(1);
  expect(second.readyState).toBe(1);

  mux.reset();
});

test('channel opens ask for image refs', async () => {
  const sent: Headers[] = [];

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (_url, init) => {
      sent.push(new Headers(init?.headers));

      return Response.json({ ok: true, rejected: [] });
    },
  });

  mux.open('/api/events');
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();

  expect(sent.map((headers) => headers.get(IMAGE_REFS_HEADER))).toEqual([IMAGE_REFS_VALUE]);
  expect(sent[0]?.get('content-type')).toBe('application/json');

  mux.reset();
});

test('reset fails live channels so their owners open them again', () => {
  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async () => Response.json({ ok: true, rejected: [] }),
  });

  const channel = mux.open('/api/events');
  let errors = 0;

  channel.addEventListener('error', () => {
    errors += 1;
  });
  mux.reset();

  expect(channel.readyState).toBe(2);
  expect(errors).toBe(1);
});

test('default openEventSource multiplexes known stream paths and passes other paths through', async () => {
  setEventSourceOpener(undefined);
  Reflect.set(globalThis, 'EventSource', FakeParent);
  globalThis.fetch = Object.assign(async () => Response.json({ ok: true }), {
    preconnect: () => {},
  });

  const muxed = openEventSource('/api/events');
  const direct = openEventSource('/custom/stream');

  expect(FakeParent.opened.map((source) => source.url)).toEqual([
    MULTIPLEX_STREAM_PATH,
    '/custom/stream',
  ]);

  muxed.close();
  direct.close();
  await flush();
});

test('cancels unread response bodies on close and failed open requests', async () => {
  const cancelled: string[] = [];

  const trackedResponse = (label: string, status = 200) =>
    new Response(
      new ReadableStream({
        cancel: () => {
          cancelled.push(label);
        },
      }),
      { status, headers: { 'Content-Type': 'application/json' } },
    );

  let openCalls = 0;

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async (url) => {
      if (url.endsWith('/open')) {
        openCalls += 1;

        return openCalls === 1
          ? trackedResponse('open-error', 500)
          : Response.json({ ok: true, rejected: [] });
      }

      return trackedResponse('close-ok');
    },
  });

  vi.useFakeTimers();

  const first = mux.open('/api/events');
  const second = mux.open('/api/push/notices');

  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-cancel');
  await flush();
  expect(cancelled).toEqual(['open-error']);

  vi.advanceTimersByTime(1000);
  await flush();
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '1' });
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelOpen, { id: '2' });

  first.close();
  await flush();
  expect(cancelled).toEqual(['open-error', 'close-ok']);

  second.close();
  mux.reset();
});
