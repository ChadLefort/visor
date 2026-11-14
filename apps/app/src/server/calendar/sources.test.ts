import { expect, test } from 'bun:test';

import type { CalendarEvent } from '@visor/shared/calendar';

import { homeCalendar } from '@/server/heartbeat/collect';

import { fixtureEvents } from './calendar.fixture';
import { aroundToday, createCalendarSources } from './sources';

const range = { start: '2026-03-08', end: '2026-03-09', timeZone: 'UTC' };

type Calendars = Record<string, unknown>;

// Home Assistant's calendar API as a fake, counting what's asked of it.
const fakeHome = (calendars: Calendars, configured = true) => {
  const asked: string[] = [];

  return {
    asked,
    home: {
      configured: async () => configured,
      calendars: async () => {
        asked.push('calendars');

        return Object.keys(calendars).map((id) => ({
          entity_id: id,
          name: id.replace('calendar.', ''),
        }));
      },
      events: async (id: string, start: Date, end: Date) => {
        asked.push(`${id} ${start.toISOString()} ${end.toISOString()}`);

        const events = calendars[id];

        if (events instanceof Error) throw events;

        return events ?? [];
      },
    },
  };
};

const sourcesWith = (
  home: Parameters<typeof createCalendarSources>[0]['home'],
  events: CalendarEvent[] = [],
) => {
  let now = Date.parse('2026-03-08T12:00:00.000Z');

  const sources = createCalendarSources({
    events: async () => events,
    home,
    now: () => now,
  });

  return { sources, later: (ms: number) => (now += ms) };
};

test('without Home Assistant the calendar is Visor’s own events and nothing is asked of it', async () => {
  const pi = fixtureEvents();
  const { home, asked } = fakeHome({ 'calendar.work': [] }, false);
  const { sources } = sourcesWith(home, pi);

  expect(await sources.read(range)).toEqual({ events: pi, home: [], google: [], reminder: '15m' });
  expect(asked).toEqual([]);
});

test('every Home Assistant calendar is read for the range and labeled with its name', async () => {
  const { home, asked } = fakeHome({
    'calendar.work': [
      {
        summary: ' Standup ',
        location: 'Room 4',
        description: '',
        uid: 'standup-1',
        start: { dateTime: '2026-03-08T09:00:00-05:00' },
        end: { dateTime: '2026-03-08T09:15:00-05:00' },
      },
    ],
    'calendar.family': [
      { summary: 'Trip', start: { date: '2026-03-08' }, end: { date: '2026-03-10' } },
      { start: { dateTime: '2026-03-08T18:00:00Z' } },
      { summary: 'No time at all' },
    ],
  });

  const { sources } = sourcesWith(home);
  const read = await sources.read(range);

  expect(read.homeError).toBeUndefined();
  expect(read.home).toEqual([
    {
      id: 'calendar.work|standup-1|2026-03-08T14:00:00.000Z',
      calendar: { id: 'calendar.work', name: 'work' },
      title: 'Standup',
      location: 'Room 4',
      time: { kind: 'timed', start: '2026-03-08T14:00:00.000Z', end: '2026-03-08T14:15:00.000Z' },
    },
    {
      id: 'calendar.family|Trip|2026-03-08',
      calendar: { id: 'calendar.family', name: 'family' },
      title: 'Trip',
      time: { kind: 'all-day', startDate: '2026-03-08', endDate: '2026-03-10' },
    },
    {
      id: 'calendar.family|Untitled event|2026-03-08T18:00:00.000Z',
      calendar: { id: 'calendar.family', name: 'family' },
      title: 'Untitled event',
      time: { kind: 'timed', start: '2026-03-08T18:00:00.000Z', end: '2026-03-08T18:00:00.000Z' },
    },
  ]);
  expect(asked).toContain('calendar.work 2026-03-08T00:00:00.000Z 2026-03-09T00:00:00.000Z');
});

test('callers share one read per range until it goes stale, or Home Assistant changes', async () => {
  const { home, asked } = fakeHome({ 'calendar.work': [] });
  const { sources, later } = sourcesWith(home);

  await Promise.all([sources.read(range), sources.read(range), sources.read(range)]);
  expect(asked).toEqual(['calendars', expect.stringContaining('calendar.work')]);

  later(60_000);
  await sources.read(range);
  expect(asked).toHaveLength(2);

  await sources.read({ ...range, end: '2026-03-10' });
  expect(asked).toHaveLength(4);

  later(2 * 60_000);
  await sources.read(range);
  expect(asked).toHaveLength(6);

  sources.clear();
  await sources.read(range);
  expect(asked).toHaveLength(8);
});

test('a glance shows what Home Assistant last said and never waits long on it', async () => {
  const pi = fixtureEvents();
  let answer = Promise.withResolvers<unknown[]>();
  const asked: string[] = [];
  let now = Date.parse('2026-03-08T12:00:00.000Z');

  const sources = createCalendarSources({
    events: async () => pi,
    home: {
      configured: async () => true,
      calendars: async () => [{ entity_id: 'calendar.work', name: 'work' }],
      events: async () => {
        asked.push('events');

        return answer.promise;
      },
    },
    now: () => now,
    firstReadMs: 20,
  });

  const event = (summary: string) => ({ summary, start: { dateTime: '2026-03-08T15:00:00Z' } });
  const titles = async () => (await sources.glance(range)).home.map((item) => item.title);

  // The first read takes too long, so Visor's own events show alone until it answers, saying the
  // rest is still on its way rather than that the day is free.
  expect(await sources.glance(range)).toMatchObject({ events: pi, home: [], reading: true });

  answer.resolve([event('Standup')]);
  expect(await titles()).toEqual(['Standup']);
  expect((await sources.glance(range)).reading).toBeUndefined();

  // Once stale, the old answer shows at once while Home Assistant is asked again.
  now += 2 * 60_000;
  answer = Promise.withResolvers<unknown[]>();
  expect(await titles()).toEqual(['Standup']);
  expect(asked).toEqual(['events', 'events']);

  answer.resolve([event('Retro')]);
  await Bun.sleep(0);
  expect(await titles()).toEqual(['Retro']);
  expect(asked).toHaveLength(2);
});

test('Home Assistant failing leaves Visor’s events and the calendars that answered', async () => {
  const pi = fixtureEvents();

  const down = sourcesWith(
    { ...fakeHome({}).home, calendars: async () => Promise.reject(new Error('offline')) },
    pi,
  );

  expect(await down.sources.read(range)).toEqual({
    events: pi,
    home: [],
    homeError: "Home Assistant's calendars couldn't be read: offline",
    google: [],
    reminder: '15m',
  });

  const garbled = sourcesWith({ ...fakeHome({}).home, calendars: async () => ({ nope: 1 }) }, pi);
  const read = await garbled.sources.read(range);

  expect(read.events).toEqual(pi);
  expect(read.homeError).toStartWith("Home Assistant's calendars couldn't be read");

  const partly = sourcesWith(
    fakeHome({
      'calendar.work': new Error('Home Assistant answered 500'),
      'calendar.family': [{ summary: 'Dinner', start: { dateTime: '2026-03-08T23:00:00Z' } }],
      'calendar.broken': 'not a list',
    }).home,
    pi,
  );

  const some = await partly.sources.read(range);

  expect(some.events).toEqual(pi);
  expect(some.home.map((event) => event.title)).toEqual(['Dinner']);
  expect(some.homeError).toBe("Couldn't read work, broken from Home Assistant.");
});

test('the heartbeat hears only Home Assistant’s timed events in its stretch, and fails with it', async () => {
  const now = Date.now();
  const at = (minutes: number) => new Date(now + minutes * 60_000).toISOString();

  const { home } = fakeHome({
    'calendar.work': [
      { summary: 'Standup', start: { dateTime: at(10) }, end: { dateTime: at(25) } },
      { summary: 'Later', start: { dateTime: at(120) }, end: { dateTime: at(150) } },
      { summary: 'Holiday', start: { date: aroundToday(now).start } },
    ],
  });

  const calendar = homeCalendar(
    createCalendarSources({ events: async () => fixtureEvents(), home }),
  );

  expect(await calendar(new Date(now), new Date(now + 35 * 60_000))).toEqual([
    {
      calendar: 'calendar.work',
      summary: 'Standup',
      start: { dateTime: at(10) },
    },
  ]);

  const failing = homeCalendar(
    createCalendarSources({
      events: async () => [],
      home: { ...home, calendars: async () => Promise.reject(new Error('offline')) },
    }),
  );

  await expect(failing(new Date(now), new Date(now + 60_000))).rejects.toThrow('offline');
});
