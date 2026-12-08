import { afterEach, expect, it } from 'bun:test';

import { FRAME_STREAM } from '@visor/shared/frame/frame';

import { fixtureHome, fixtureToday } from '../testing/sections.fixture';
import { createStore } from './store';
import { parseSection, retryDelay, startStream, STREAM_URL } from './stream';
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

type Handle = ReturnType<typeof setTimeout>;

// Real handles that never fire, so the stream's timers run only when a test fires them.
const handles = new Set<Handle>();

afterEach(() => {
  for (const handle of handles) clearTimeout(handle);

  handles.clear();
});

const harness = (status: number | undefined = 200) => {
  FakeSource.opened = [];

  const timers: { run: () => void; ms: number; handle: Handle }[] = [];
  let clock = 1000;
  const store = createStore({ connection: { state: 'connecting' } });

  const deps: StreamDeps = {
    open: (url) => new FakeSource(url),
    probe: () => Promise.resolve(status),
    now: () => clock,
    setTimer: (run, ms) => {
      const handle = setTimeout(() => undefined, 2 ** 31 - 1);

      handles.add(handle);
      timers.push({ run, ms, handle });

      return handle;
    },
    clearTimer: (timer) => {
      const index = timers.findIndex(({ handle }) => handle === timer);

      if (index >= 0) timers.splice(index, 1);
    },
    random: () => 0.5,
  };

  const fire = () => {
    const timer = timers.shift();

    timer?.run();

    return timer?.ms;
  };

  return {
    store,
    deps,
    timers,
    fire,
    tick: (ms: number) => (clock += ms),
    source: () => FakeSource.opened.at(-1),
  };
};

const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

it("parses each section with its schema and refuses what doesn't match", () => {
  const today = fixtureToday(Date.now());

  expect(parseSection('today', JSON.stringify(today))).toEqual(today);
  expect(parseSection('today', '{"events":"no"}')).toBeUndefined();
  expect(parseSection('night', 'not json')).toBeUndefined();
});

it('doubles the wait from a second to a minute, with jitter', () => {
  expect(retryDelay(0, () => 0.5)).toBe(1000);
  expect(retryDelay(3, () => 0.5)).toBe(8000);
  expect(retryDelay(20, () => 0.5)).toBe(60_000);
  expect(retryDelay(0, () => 0)).toBe(750);
  expect(retryDelay(0, () => 1)).toBe(1250);
});

it('keeps the last good section when a bad one comes, and skips one that has not changed', () => {
  const { store, deps, source } = harness();
  const stop = startStream(store, deps);
  const home = fixtureHome();
  let renders = 0;

  store.subscribe('home', () => renders++);
  expect(source()?.url).toBe(STREAM_URL);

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
  const { store, deps, source } = harness();
  const stop = startStream(store, deps);

  source()?.send('brightness', { day: 60, night: 5 });
  store.set('brightness', { day: 20, night: 5 });
  expect(store.get('streamedBrightness')).toEqual({ day: 60, night: 5 });

  source()?.send('brightness', { day: 20, night: 5 });
  expect(store.get('streamedBrightness')).toEqual({ day: 20, night: 5 });

  stop();
});

it('marks the data stale and reconnects with backoff when the stream fails', async () => {
  const { store, deps, source, fire, tick } = harness();

  startStream(store, deps);

  const first = source();

  first?.send('night', { start: '23:00', end: '06:00' });
  tick(5000);
  first?.onerror?.(new Event('error'));
  await settle();

  expect(first?.closed).toBe(true);
  expect(store.get('connection')).toEqual({ state: 'offline', since: 1000 });
  expect(store.get('night')).toEqual({ start: '23:00', end: '06:00' });
  expect(fire()).toBe(1000);
  expect(FakeSource.opened).toHaveLength(2);

  source()?.onerror?.(new Event('error'));
  await settle();
  expect(fire()).toBe(2000);

  source()?.onopen?.(new Event('open'));
  expect(store.get('connection').state).toBe('live');

  source()?.onerror?.(new Event('error'));
  await settle();
  expect(fire()).toBe(1000);
});

it('says the frame is unpaired when the stream answers 401', async () => {
  const { store, deps, source } = harness(401);

  startStream(store, deps);
  source()?.onerror?.(new Event('error'));
  await settle();

  expect(store.get('connection')).toEqual({ state: 'unpaired' });
});

it('stays on the pair screen through the retries of a revoked frame', async () => {
  const { store, deps, source, fire } = harness(401);
  const states: string[] = [];

  store.subscribe('connection', () => states.push(store.get('connection').state));
  startStream(store, deps);

  for (let attempt = 0; attempt < 3; attempt++) {
    source()?.onerror?.(new Event('error'));
    await settle();
    fire();
  }

  expect(states).toEqual(['offline', 'unpaired']);
});

it('reconnects after a long silence once Visor has pinged', async () => {
  const { store, deps, source, timers, fire } = harness();

  startStream(store, deps);
  expect(timers).toHaveLength(0);

  source()?.send('ping', {});
  expect(timers.map(({ ms }) => ms)).toEqual([FRAME_STREAM.silenceMs]);

  fire();
  await settle();
  expect(store.get('connection').state).toBe('offline');
  expect(fire()).toBe(1000);
  expect(FakeSource.opened).toHaveLength(2);
});

it('hands each doorbell ring to the store with when it was heard, even the same one twice', () => {
  const { store, deps, source, tick } = harness();
  const stop = startStream(store, deps);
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
