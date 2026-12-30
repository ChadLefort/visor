import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test';

import { DEFAULT_FRAME_LAYOUT, FrameEventNames } from '@visor/frame-shared/wire/frame';
import type { FrameToday, FrameVoice } from '@visor/frame-shared/wire/frame';
import { NO_FRAME_SERVERS } from '@visor/frame-shared/wire/servers';
import { emptyDashboard } from '@visor/shared/home/dashboard.fixture';

import { createMemorySecretRows } from '~/server/database/secret-rows';

import { createFrameHub } from './hub';
import type { FrameSection, FrameSources, SectionSource } from './hub';
import { createFrame } from './service';
import { CLOCK, todo } from './today.fixture';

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

beforeEach(() => vi.useFakeTimers());

afterEach(() => vi.useRealTimers());

const settle = async (ms = 0) => {
  vi.advanceTimersByTime(ms);

  for (let tick = 0; tick < 5; tick++) await Promise.resolve();
};

const listen = (hub: ReturnType<typeof createFrameHub>) => {
  const sent: { section: FrameSection; data: string }[] = [];
  const stop = hub.subscribe((section, data) => sent.push({ section, data }));

  return { sent, stop, of: (section: FrameSection) => sent.filter((e) => e.section === section) };
};

const SECTION_COUNT = FrameEventNames.length + 1;

describe('frame hub', () => {
  test('sends every section on connect, then only what changed', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources);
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
    await settle(250);

    expect(frame.of('today')).toHaveLength(2);
    expect(JSON.parse(frame.of('today')[1]?.data ?? '{}').todos[0].title).toBe('Feed the cat');
    expect(frame.of('photos')).toHaveLength(1);
    frame.stop();
    hub.close();
  });

  test('does not resend a section whose JSON did not change', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources);
    const frame = listen(hub);

    await settle();
    fixture.change('photos');
    fixture.change('home');
    await settle(250);
    fixture.change('photos');
    await settle(250);

    expect(fixture.reads.photos).toBe(3);
    expect(frame.of('photos')).toHaveLength(1);
    expect(frame.of('home')).toHaveLength(1);
    frame.stop();
    hub.close();
  });

  test('reads a burst of changes once', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources);
    const frame = listen(hub);

    await settle();

    for (let index = 0; index < 10; index++) fixture.change('today');

    await settle(249);
    expect(fixture.reads.today).toBe(1);
    await settle(1);
    expect(fixture.reads.today).toBe(2);
    await settle(2000);
    expect(fixture.reads.today).toBe(2);
    frame.stop();
    hub.close();
  });

  test('a burst longer than the longest wait still reads', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources);
    const frame = listen(hub);

    await settle();

    for (let index = 0; index < 30; index++) {
      fixture.change('today');
      await settle(100);
    }

    expect(fixture.reads.today).toBeGreaterThan(1);
    frame.stop();
    hub.close();
  });

  test('a second frame gets the current sections without another read', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources);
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
    const hub = createFrameHub(fixture.sources);
    const frame = listen(hub);

    await settle();

    const good = values.night;

    values.night = { start: '25:00', end: 'later' };
    fixture.change('night');
    await settle(250);
    values.night = good;

    expect(fixture.reads.night).toBe(2);
    expect(frame.of('night')).toHaveLength(1);
    frame.stop();
    hub.close();
  });

  test('stops watching once the last frame leaves', async () => {
    const fixture = fixtureSources();
    const hub = createFrameHub(fixture.sources);
    const frame = listen(hub);

    expect(fixture.watching()).toBe(SECTION_COUNT);
    frame.stop();
    expect(fixture.watching()).toBe(0);
    hub.close();
  });
});

test('Today goes out without the weather while Home Assistant hangs', async () => {
  const nothing = async () => {};

  const unasked = async () => {
    throw new Error('Today asked for something it doesn’t show.');
  };

  const quiet = <T>(value: T) => ({
    snapshot: () => value,
    subscribe: () => () => {},
    refresh: () => {},
    close: () => {},
  });

  const frame = createFrame({
    secrets: createMemorySecretRows(),
    lan: () => undefined,
    authorities: async () => ({ authorities: [], keys: [] }),
    dashboard: async () => emptyDashboard({ todos: [todo()] }),
    watchCommits: () => () => {},
    weather: () => new Promise(() => {}),
    linked: async () => [],
    watchLinked: () => () => {},
    linkedChat: async () => undefined,
    archived: async () => [],
    messages: async () => [],
    instances: () => [],
    operations: {
      approve: nothing,
      reply: nothing,
      snooze: nothing,
      dismiss: nothing,
      completeTodo: nothing,
      reopenTodo: nothing,
    },
    theme: {
      read: async () => ({ id: 'one-dark', name: 'One Dark', scheme: 'dark', tokens: {} }),
      watch: () => () => {},
    },
    home: () => ({
      ...quiet({ connected: false, areas: [], entities: [] }),
      call: unasked,
      map: unasked,
      sensorRange: unasked,
      mediaQueue: unasked,
      mediaArt: unasked,
      upkeep: unasked,
      catalog: unasked,
    }),
    voice: () => ({
      ...quiet<FrameVoice>({ phase: 'idle', at: new Date(CLOCK.now).toISOString() }),
      satellites: () => [],
    }),
    forecast: () => quiet({ hourly: [], daily: [] }),
    history: () => quiet({}),
    servers: quiet(NO_FRAME_SERVERS),
    photos: {
      configured: async () => false,
      albums: unasked,
      assets: unasked,
      recent: unasked,
      photo: unasked,
      facesRefused: () => false,
      searchRefused: () => false,
    },
    camera: { config: unasked, offer: unasked },
    cameraEvents: () => ({
      ...quiet(Promise.resolve([])),
      onRing: () => () => {},
      today: unasked,
      quiet: () => {},
    }),
    calendar: { read: unasked, calendars: unasked },
    listen: unasked,
    unlisten: () => {},
    timeZone: () => CLOCK.timeZone,
    appDirectory: '',
  });

  const shown = listen(frame.hub);

  await settle();
  await settle(2000);
  await settle();

  const [sent] = shown.of('today').map(({ data }) => JSON.parse(data));

  expect(sent?.todos).toMatchObject([{ title: 'Take out the bins' }]);
  expect(sent).not.toHaveProperty('weather');
  shown.stop();
  frame.close();
});
