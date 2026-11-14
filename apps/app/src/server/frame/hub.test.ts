import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';

import { DEFAULT_FRAME_LAYOUT, FrameEventNames, type FrameToday } from '@visor/shared/frame';

import { createFrameHub, type FrameSection, type FrameSources, type SectionSource } from './hub';

const today = (title: string): FrameToday => ({
  events: [],
  todos: [{ id: 'todo-1', title, overdue: false, done: false }],
  needs: [],
  needsCount: 0,
  working: [],
});

const values: Record<FrameSection, unknown> = {
  today: today('Water the plants'),
  home: { connected: true, areas: [], entities: [] },
  voice: { phase: 'idle', at: '2026-11-11T00:00:00.000Z' },
  photos: { seconds: 30, order: 'album', photos: [{ id: 'a' }, { id: 'b' }] },
  night: { start: '22:00', end: '07:00' },
  brightness: { night: 5 },
  theme: { id: 'one-dark', name: 'One Dark', scheme: 'dark', tokens: { bg: '#1b1f24' } },
  weather: { hourly: [], daily: [] },
  layout: DEFAULT_FRAME_LAYOUT,
  history: {},
  cameras: [],
  servers: { connected: false, systems: [], containers: [] },
};

// Each section's source counts its reads and lets the test say it changed.
const fixtureSources = () => {
  const reads: Record<FrameSection, number> = {
    today: 0,
    home: 0,
    voice: 0,
    photos: 0,
    night: 0,
    brightness: 0,
    theme: 0,
    weather: 0,
    layout: 0,
    history: 0,
    cameras: 0,
    servers: 0,
  };

  const changed = new Map<FrameSection, () => void>();
  let watching = 0;

  const source = (section: FrameSection): SectionSource => ({
    read: () => {
      reads[section]++;

      return structuredClone(values[section]);
    },
    watch: (notify) => {
      changed.set(section, notify);
      watching++;

      return () => {
        changed.delete(section);
        watching--;
      };
    },
  });

  const sources = Object.fromEntries(
    (Object.keys(values) as FrameSection[]).map((section) => [section, source(section)]),
  ) as FrameSources;

  return {
    sources,
    reads,
    change: (section: FrameSection) => changed.get(section)?.(),
    watching: () => watching,
  };
};

beforeEach(() => jest.useFakeTimers());

afterEach(() => jest.useRealTimers());

// Runs the hub's timers that are due by then; each read publishes once its source has answered,
// a few microtasks later.
const settle = async (ms = 0) => {
  jest.advanceTimersByTime(ms);

  for (let tick = 0; tick < 5; tick++) await Promise.resolve();
};

const listen = (hub: ReturnType<typeof createFrameHub>) => {
  const sent: { section: FrameSection; data: string }[] = [];
  const stop = hub.subscribe((section, data) => sent.push({ section, data }));

  return { sent, stop, of: (section: FrameSection) => sent.filter((e) => e.section === section) };
};

// Every named section, and Beszel's servers beside them.
const SECTION_COUNT = FrameEventNames.length + 1;

describe('frame hub', () => {
  test('sends every section on connect, then only what changed', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources, { debounceMs: 5 });
    const frame = listen(hub);

    await settle();
    expect(frame.sent.map((event) => event.section).toSorted()).toEqual([
      'brightness',
      'cameras',
      'history',
      'home',
      'layout',
      'night',
      'photos',
      'servers',
      'theme',
      'today',
      'voice',
      'weather',
    ]);

    values.today = today('Feed the cat');
    fixture.change('today');
    await settle(5);

    expect(frame.of('today')).toHaveLength(2);
    expect(JSON.parse(frame.of('today')[1]?.data ?? '{}').todos[0].title).toBe('Feed the cat');
    expect(frame.of('photos')).toHaveLength(1);
    frame.stop();
    hub.close();
  });

  test('does not resend a section whose JSON did not change', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources, { debounceMs: 5 });
    const frame = listen(hub);

    await settle();
    fixture.change('photos');
    fixture.change('home');
    await settle(5);
    fixture.change('photos');
    await settle(5);

    expect(fixture.reads.photos).toBe(3);
    expect(frame.of('photos')).toHaveLength(1);
    expect(frame.of('home')).toHaveLength(1);
    frame.stop();
    hub.close();
  });

  test('reads a burst of changes once', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources, { debounceMs: 20 });
    const frame = listen(hub);

    await settle();

    for (let index = 0; index < 10; index++) fixture.change('today');

    await settle(19);
    expect(fixture.reads.today).toBe(1);
    await settle(1);
    expect(fixture.reads.today).toBe(2);
    await settle(100);
    expect(fixture.reads.today).toBe(2);
    frame.stop();
    hub.close();
  });

  test('a burst longer than the longest wait still reads', async () => {
    const fixture = fixtureSources();
    let time = 0;
    const hub = createFrameHub(fixture.sources, { debounceMs: 20, maxWaitMs: 50, now: () => time });
    const frame = listen(hub);

    await settle();

    // A change every 10 ms never lets the 20 ms wait settle, so only the longest wait reads.
    for (let index = 0; index < 10; index++) {
      time += 10;
      fixture.change('today');
      await settle(10);
    }

    expect(fixture.reads.today).toBeGreaterThan(1);
    frame.stop();
    hub.close();
  });

  test('a second frame gets the current sections without another read', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources, { debounceMs: 5 });
    const first = listen(hub);

    await settle();

    const second = listen(hub);

    expect(second.sent).toHaveLength(SECTION_COUNT);
    expect(fixture.reads.today).toBe(1);
    first.stop();
    second.stop();
    hub.close();
  });

  test('skips a section that breaks the contract and keeps the last good one', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources, { debounceMs: 5 });
    const frame = listen(hub);

    await settle();

    const good = values.night;

    values.night = { start: '25:00', end: 'later' };
    fixture.change('night');
    await settle(5);
    values.night = good;

    expect(fixture.reads.night).toBe(2);
    expect(frame.of('night')).toHaveLength(1);
    frame.stop();
    hub.close();
  });

  test('stops watching once the last frame leaves', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources, { debounceMs: 5 });
    const frame = listen(hub);

    expect(fixture.watching()).toBe(SECTION_COUNT);
    frame.stop();
    expect(fixture.watching()).toBe(0);
    hub.close();
  });
});
