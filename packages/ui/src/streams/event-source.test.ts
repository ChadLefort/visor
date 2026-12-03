import { afterEach, expect, test, vi } from 'bun:test';

import { MULTIPLEX_EVENTS, MULTIPLEX_STREAM_PATH } from '@visor/shared/streams/multiplex';

import { createStreamMultiplexer, openEventSource, setEventSourceOpener } from './event-source';

class FakeParent extends EventTarget {
  static opened: FakeParent[] = [];
  closed = false;

  constructor(readonly url: string) {
    super();
    FakeParent.opened.push(this);
  }

  emit(type: string, data?: unknown) {
    if (type === 'error' || type === 'open') {
      this.dispatchEvent(new Event(type));

      return;
    }

    this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) }));
  }

  close() {
    this.closed = true;
  }
}

const flush = async (turns = 6) => {
  for (let index = 0; index < turns; index += 1) {
    await Promise.resolve();
  }
};

const savedEventSource = Reflect.get(globalThis, 'EventSource');
const savedFetch = globalThis.fetch;

afterEach(() => {
  vi.useRealTimers();
  FakeParent.opened = [];
  setEventSourceOpener((path, init) => new EventSource(path, init));

  if (savedEventSource === undefined) Reflect.deleteProperty(globalThis, 'EventSource');
  else Reflect.set(globalThis, 'EventSource', savedEventSource);

  globalThis.fetch = savedFetch;
});

test('batches concurrent channels over one EventSource and delivers lifecycle events independently', async () => {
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
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.channelEnd, { id: '2' });

  expect(second.readyState).toBe(2);
  expect(secondErrors).toBe(1);
  expect(first.readyState).toBe(1);
  expect(FakeParent.opened[0]?.closed).toBe(false);

  first.close();
  await flush();
  expect(FakeParent.opened[0]?.closed).toBe(true);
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

test('fails all active channels on parent drop or stale timeout so callers can reconnect on a new parent', async () => {
  vi.useFakeTimers();

  const mux = createStreamMultiplexer({
    createSource: (url) => new FakeParent(url) as unknown as EventSource,
    fetch: async () => Response.json({ ok: true }),
    staleMs: 6000,
  });

  const errors: string[] = [];
  const a = mux.open('/api/events');
  const b = mux.open('/api/code/changes?folder=%2Frepo');

  a.addEventListener('error', () => errors.push('a'));
  b.addEventListener('error', () => errors.push('b'));
  FakeParent.opened[0]?.emit(MULTIPLEX_EVENTS.session, 'session-1');
  await flush();

  FakeParent.opened[0]?.emit('error');
  expect(errors).toEqual(['a', 'b']);
  expect(a.readyState).toBe(2);
  expect(b.readyState).toBe(2);
  expect(FakeParent.opened[0]?.closed).toBe(true);

  const c = mux.open('/api/events');

  c.addEventListener('error', () => errors.push('c'));
  expect(FakeParent.opened).toHaveLength(2);
  vi.advanceTimersByTime(4000);
  FakeParent.opened[1]?.emit(MULTIPLEX_EVENTS.ping, '');
  vi.advanceTimersByTime(4000);
  expect(c.readyState).toBe(0);

  vi.advanceTimersByTime(4000);
  expect(c.readyState).toBe(2);
  expect(errors).toEqual(['a', 'b', 'c']);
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
