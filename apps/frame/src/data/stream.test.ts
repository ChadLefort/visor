import { afterEach, beforeEach, expect, it, vi } from 'bun:test';

import { FRAME_STREAM, framePath } from '@visor/frame-shared/wire/frame';

import { fixtureHome, fixtureToday } from '../testing/sections.fixture';
import { settle } from '../testing/settle.fixture';
import { store } from './store';
import { retryDelay, startStream } from './stream';
import type { StreamDeps } from './stream';

class FakeSource {
  static opened: FakeSource[] = [];
  readonly listeners = new Map<string, ((event: Event) => void)[]>();
  onopen: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  closed = false;

  constructor(readonly url: string) {
    FakeSource.opened.push(this);
  }

  addEventListener(name: string, listener: (event: Event) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }

  close() {
    this.closed = true;
  }

  send(name: string, data: unknown) {
    const event = new MessageEvent(name, {
      data: typeof data === 'string' ? data : JSON.stringify(data),
    });

    for (const listener of this.listeners.get(name) ?? []) listener(event);
  }
}

const stops: (() => void)[] = [];

const STREAMED = ['today', 'home', 'night', 'brightness', 'streamedBrightness', 'ring'] as const;

const run: typeof startStream = (...args) => {
  const stop = startStream(...args);

  stops.push(stop);

  return stop;
};

beforeEach(() => vi.useFakeTimers());

afterEach(() => {
  for (const stop of stops.splice(0)) stop();

  for (const key of STREAMED) store.set(key, undefined);

  vi.useRealTimers();
});

const watch = (...args: Parameters<typeof store.subscribe>) => stops.push(store.subscribe(...args));

const harness = (status: number | undefined = 200) => {
  FakeSource.opened = [];

  let clock = 1000;

  store.set('connection', { state: 'connecting' });

  const deps: StreamDeps = {
    open: (url) => new FakeSource(url),
    probe: () => Promise.resolve(status),
    now: () => clock,
  };

  return {
    deps,
    tick: (ms: number) => (clock += ms),
    source: () => FakeSource.opened.at(-1),
  };
};

// oxlint-disable-next-line visor/comments -- backoff jitter lives in the stream module
// Each retry waits its backoff give or take a quarter.
const reopensAfter = (ms: number) => {
  const opened = FakeSource.opened.length;

  vi.advanceTimersByTime(ms * 0.75 - 1);
  expect(FakeSource.opened).toHaveLength(opened);
  vi.advanceTimersByTime(ms * 0.5 + 1);
  expect(FakeSource.opened).toHaveLength(opened + 1);
};

it("parses each section with its schema and refuses what doesn't match", () => {
  const { deps, source } = harness();
  const stop = run(store, deps);
  const today = fixtureToday(Date.now());

  source()?.send('today', today);
  expect(store.get('today')).toEqual(today);

  source()?.send('today', '{"events":"no"}');
  source()?.send('today', 'not json');
  expect(store.get('today')).toEqual(today);

  stop();
});

it('doubles the wait from a second to a minute, with jitter', () => {
  expect(retryDelay(0, () => 0.5)).toBe(1000);
  expect(retryDelay(3, () => 0.5)).toBe(8000);
  expect(retryDelay(20, () => 0.5)).toBe(60_000);
  expect(retryDelay(0, () => 0)).toBe(750);
  expect(retryDelay(0, () => 1)).toBe(1250);
});

it('keeps the last good section when a bad one comes, and skips one that has not changed', () => {
  const { deps, source } = harness();
  const stop = run(store, deps);
  const home = fixtureHome();
  let renders = 0;

  watch('home', () => renders++);
  expect(source()?.url).toBe(framePath('stream'));

  source()?.onopen?.(new Event('open'));
  source()?.send('home', home);
  expect(store.get('home')).toEqual(home);
  expect(store.get('connection')).toEqual({ state: 'live', since: undefined });

  source()?.send('home', { connected: 'yes' });
  source()?.send('home', home);
  expect(store.get('home')).toEqual(home);
  expect(renders).toBe(1);

  stop();
  expect(source()?.closed).toBe(true);
});

it("keeps Visor's brightness apart from one the quick controls show before Visor takes it", () => {
  const { deps, source } = harness();
  const stop = run(store, deps);

  source()?.send('brightness', { day: 60, night: 5 });
  store.set('brightness', { day: 20, night: 5 });
  expect(store.get('streamedBrightness')).toEqual({ day: 60, night: 5 });

  source()?.send('brightness', { day: 20, night: 5 });
  expect(store.get('streamedBrightness')).toEqual({ day: 20, night: 5 });

  stop();
});

it('marks the data stale and reconnects with backoff when the stream fails', async () => {
  const { deps, source, tick } = harness();

  run(store, deps);

  const first = source();

  first?.send('night', { start: '23:00', end: '06:00' });
  tick(5000);
  first?.onerror?.(new Event('error'));
  await settle();

  expect(first?.closed).toBe(true);
  expect(store.get('connection')).toEqual({ state: 'offline', since: 1000 });
  expect(store.get('night')).toEqual({ start: '23:00', end: '06:00' });
  reopensAfter(1000);

  source()?.onerror?.(new Event('error'));
  await settle();
  reopensAfter(2000);

  source()?.onopen?.(new Event('open'));
  expect(store.get('connection').state).toBe('live');

  source()?.onerror?.(new Event('error'));
  await settle();
  reopensAfter(1000);
});

it('says the frame is unpaired when the stream answers 401', async () => {
  const { deps, source } = harness(401);

  run(store, deps);
  source()?.onerror?.(new Event('error'));
  await settle();

  expect(store.get('connection')).toEqual({ state: 'unpaired' });
});

it('stays on the pair screen through the retries of a revoked frame', async () => {
  const { deps, source } = harness(401);
  const states: string[] = [];

  watch('connection', () => states.push(store.get('connection').state));
  run(store, deps);

  for (let attempt = 0; attempt < 3; attempt++) {
    source()?.onerror?.(new Event('error'));
    await settle();
    vi.runOnlyPendingTimers();
  }

  expect(states).toEqual(['offline', 'unpaired']);
});

it('reconnects after a long silence once Visor has pinged', async () => {
  const { deps, source } = harness();

  run(store, deps);
  vi.advanceTimersByTime(FRAME_STREAM.silenceMs * 2);
  expect(store.get('connection').state).toBe('connecting');

  source()?.send('ping', {});
  vi.advanceTimersByTime(FRAME_STREAM.silenceMs - 1);
  expect(store.get('connection').state).toBe('connecting');

  vi.advanceTimersByTime(1);
  await settle();
  expect(store.get('connection').state).toBe('offline');
  reopensAfter(1000);
});

it('hands each doorbell ring to the store with when it was heard, even the same one twice', () => {
  const { deps, source, tick } = harness();
  const stop = run(store, deps);
  const ring = { camera: 'camera.front_gate_doorbell', at: '2026-11-12T20:00:00.000Z' };

  source()?.send('ring', ring);
  expect(store.get('ring')).toEqual({ ...ring, heard: 1000 });

  // Unlike a section, a ring that matches the last one is still a new press.
  tick(40_000);
  source()?.send('ring', ring);
  expect(store.get('ring')).toEqual({ ...ring, heard: 41_000 });

  source()?.send('ring', { camera: 'light.porch', at: 'x' });
  expect(store.get('ring')?.heard).toBe(41_000);
  stop();
});
