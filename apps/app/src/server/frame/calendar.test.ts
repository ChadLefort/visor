import { describe, expect, it } from 'bun:test';

import {
  FRAME_CALENDAR_LIMITS,
  FrameCalendarParamsSchema,
} from '@visor/frame-shared/wire/calendar';
import type { FrameTheme } from '@visor/frame-shared/wire/frame';
import { mixHex } from '@visor/shared/appearance/themes';
import { ROSE_RED_SHARE } from '@visor/shared/calendar/calendar-sources';
import type { CalendarList, CalendarSources } from '@visor/shared/calendar/calendar-sources';
import type { Dashboard } from '@visor/shared/home/dashboard';
import * as z from 'zod/mini';

import { buildFrameCalendar, frameCalendarRequest, todayDashboard } from './calendar';
import { dashboard as fixtureDashboard } from './today.fixture';

const THEME: FrameTheme = {
  id: 'one-dark',
  name: 'One Dark',
  scheme: 'dark',
  tokens: {
    'bg-solid': '#1e2127',
    sidebar: '#1b1e23',
    panel: '#282c34',
    'panel-dark': '#21252b',
    blue: '#61afef',
    orange: '#d19a66',
    green: '#98c379',
    cyan: '#56b6c2',
    red: '#e06c75',
    purple: '#c678dd',
    yellow: '#e5c07b',
    teal: '#4ec9b0',
  },
};

const CLOCK = { now: Date.parse('2026-12-04T15:00:00.000Z'), timeZone: 'UTC' };
const WEEK = frameCalendarRequest('week', '2026-12-02', 'UTC');

const baseDashboard = (overrides: Partial<Dashboard> = {}): Dashboard =>
  ({
    tickets: [],
    chats: [],
    todos: [],
    crons: [],
    ...overrides,
  }) as unknown as Dashboard;

describe('buildFrameCalendar', () => {
  it('merges Visor, Home Assistant, Google, todos, snoozed chats, and cron runs with resolved colors', () => {
    const sources: CalendarSources = {
      reminder: '15m',
      events: [
        {
          id: 'event-11111111-1111-4111-8111-111111111111',
          revision: 1,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          title: 'Overnight deploy',
          body: 'Join https://meet.example.com/secret passcode: 123456',
          location: 'Server room',
          reminder: '30m',
          time: {
            kind: 'timed',
            start: '2026-12-04T23:00:00.000Z',
            end: '2026-12-05T02:00:00.000Z',
            timeZone: 'UTC',
          },
        },
        {
          id: 'event-22222222-2222-4222-8222-222222222222',
          revision: 1,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          title: 'Default reminder standup',
          body: '',
          reminder: '15m',
          time: {
            kind: 'timed',
            start: '2026-12-04T16:00:00.000Z',
            end: '2026-12-04T16:30:00.000Z',
            timeZone: 'UTC',
          },
        },
      ],
      home: [
        {
          id: 'trash-1',
          calendar: { id: 'calendar.garbage', name: 'Garbage Pickup' },
          title: 'Bins out',
          time: { kind: 'all-day', startDate: '2026-12-03', endDate: '2026-12-04' },
          reminder: 'none',
        },
      ],
      google: [
        {
          id: 'g-1',
          calendar: { id: 'fam@group.calendar.google.com', name: 'Family' },
          title: 'Dentist',
          location: '12 Main St',
          description: '<p>Bring <b>card</b> &amp; ID</p>',
          time: {
            kind: 'timed',
            start: '2026-12-04T18:00:00.000Z',
            end: '2026-12-04T19:00:00.000Z',
          },
        },
      ],
      homeError: 'One sensor timed out',
    };

    const list: CalendarList = {
      newEvents: 'pi',
      errors: ['Google rate notice'],
      calendars: [
        { key: 'pi', source: 'pi', name: 'Visor', writable: true, hidden: false },
        {
          key: 'home-assistant:calendar.garbage',
          source: 'home-assistant',
          name: 'Garbage Pickup',
          writable: false,
          hidden: false,
          style: { color: 'green' },
        },
        {
          key: 'google:fam@group.calendar.google.com',
          source: 'google',
          name: 'Family',
          writable: true,
          hidden: false,
          color: '#111111',
        },
        {
          key: 'google:hidden@group.calendar.google.com',
          source: 'google',
          name: 'Hidden',
          writable: false,
          hidden: true,
        },
      ],
    };

    const dashboard = baseDashboard({
      todos: [
        {
          id: 'todo-1',
          title: 'Renew license',
          dueAt: '2026-12-02T12:00:00.000Z',
          notes: 'Check https://dmv.example.com/renew',
          repeat: { kind: 'yearly' },
          revision: 1,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ] as unknown as Dashboard['todos'],
      chats: [
        {
          key: 'chat-11111111-1111-4111-8111-111111111111',
          kind: 'chat',
          summary: 'Follow up with plumber',
          status: 'idle',
          snoozedUntil: '2026-12-05T14:00:00.000Z',
          updatedAt: '2026-12-04T10:00:00.000Z',
        },
      ] as unknown as Dashboard['chats'],
      crons: [
        {
          id: 'cron-frequent',
          name: 'Health ping',
          enabled: true,
          schedule: { kind: 'interval', every: 2, unit: 'hours' },
          timeZone: 'UTC',
          nextRunAt: '2026-12-04T16:00:00.000Z',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'cron-off',
          name: 'Paused cron',
          enabled: false,
          schedule: { kind: 'interval', every: 1, unit: 'hours' },
          timeZone: 'UTC',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ] as unknown as Dashboard['crons'],
    });

    const result = buildFrameCalendar({
      request: WEEK,
      sources,
      list,
      dashboard,
      theme: THEME,
      clock: CLOCK,
    });

    expect(result.today).toBe('2026-12-04');
    expect(result).toMatchObject({
      start: '2026-11-30',
      end: '2026-12-07',
      label: 'Nov 30 to Dec 6, 2026',
      anchors: { start: '2026-11-30', end: '2026-12-07' },
      showsToday: true,
    });
    expect(result.kindColors.google).toBe(mixHex('#c678dd', '#e06c75', ROSE_RED_SHARE));
    expect(result.calendars.map((c) => c.key)).toEqual([
      'pi',
      'home-assistant:calendar.garbage',
      'google:fam@group.calendar.google.com',
    ]);
    expect(result.calendars[1]).toMatchObject({ color: '#98c379', icon: 'trash' });
    expect(result.calendars[2]?.icon).toBe('users');
    expect(result.calendars[2]?.color).not.toBe('#111111');
    expect(result.schedules).toHaveLength(1);
    expect(result.schedules[0]?.id).toBe('cron-frequent');

    const overnight = result.items.filter((item) => item.title === 'Overnight deploy');

    expect(overnight.map((item) => [item.day, Boolean(item.continues), item.chipTime])).toEqual([
      ['2026-12-04', false, '11p'],
      ['2026-12-05', true, undefined],
    ]);
    expect(overnight[0]?.notes).toBe('Join meet.example.com link passcode hidden');
    expect(overnight[0]?.reminder).toBe('30m');
    expect(result.items.find((item) => item.title === 'Dentist')?.notes).toBe('Bring card & ID');

    const standup = result.items.find((item) => item.title === 'Default reminder standup');

    expect(standup?.reminder).toBeUndefined();

    const bins = result.items.find((item) => item.title === 'Bins out');

    expect(bins).toMatchObject({
      kind: 'home',
      allDay: true,
      icon: 'trash',
      reminder: 'Off',
      reminderOff: true,
    });

    const todo = result.items.find((item) => item.kind === 'todo');

    expect(todo?.todo).toMatchObject({
      id: 'todo-1',
      due: '2026-12-02',
      overdue: true,
      done: false,
      repeats: true,
      notes: 'Check dmv.example.com link',
    });

    const snoozed = result.items.find((item) => item.kind === 'snoozed');

    expect(snoozed).toMatchObject({
      day: '2026-12-05',
      chat: { key: 'chat-11111111-1111-4111-8111-111111111111', readable: false },
    });

    const groupedRun = result.items.find(
      (item) => item.kind === 'run' && item.day === '2026-12-05',
    );

    expect(groupedRun?.cron?.runTimes?.length).toBeGreaterThan(4);
    expect(groupedRun?.cron?.runsLabel).toContain('runs');
    expect(result.errors).toEqual(['One sensor timed out', 'Google rate notice']);
  });

  it('keeps real events, todos, and snoozed chats when cron runs exceed the item limit', () => {
    const month = frameCalendarRequest('month', '2026-12-19', 'UTC');
    const clock = { now: Date.parse('2026-11-30T00:00:00.000Z'), timeZone: 'UTC' };

    const crons = Array.from({ length: 4 }, (_, index) => ({
      id: `cron-${index}`,
      name: `Worker ${index}`,
      enabled: true,
      schedule: { kind: 'interval', every: 6, unit: 'hours' },
      timeZone: 'UTC',
      nextRunAt: '2026-11-30T01:00:00.000Z',
      createdAt: '2026-11-01T00:00:00.000Z',
    })) as unknown as Dashboard['crons'];

    const sources: CalendarSources = {
      events: [
        {
          id: 'event-last-day',
          revision: 1,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
          title: 'Visor event on last day',
          body: '',
          time: {
            kind: 'timed',
            start: '2027-01-10T15:00:00.000Z',
            end: '2027-01-10T16:00:00.000Z',
            timeZone: 'UTC',
          },
        },
      ],
      home: [
        {
          id: 'home-last-day',
          calendar: { id: 'calendar.home', name: 'Home' },
          title: 'Home event on last day',
          time: { kind: 'all-day', startDate: '2027-01-10', endDate: '2027-01-11' },
        },
      ],
      google: [
        {
          id: 'google-last-day',
          calendar: { id: 'fam@group.calendar.google.com', name: 'Family' },
          title: 'Google event on last day',
          time: {
            kind: 'timed',
            start: '2027-01-10T18:00:00.000Z',
            end: '2027-01-10T19:00:00.000Z',
          },
        },
      ],
    };

    const list: CalendarList = {
      newEvents: 'pi',
      errors: [],
      calendars: [{ key: 'pi', source: 'pi', name: 'Visor', writable: true, hidden: false }],
    };

    const dashboard = baseDashboard({
      crons,
      todos: [
        {
          id: 'todo-last-day',
          title: 'Todo on last day',
          dueAt: '2027-01-10T12:00:00.000Z',
          revision: 1,
          createdAt: '2026-11-01T00:00:00.000Z',
          updatedAt: '2026-11-01T00:00:00.000Z',
        },
      ] as unknown as Dashboard['todos'],
      chats: [
        {
          key: 'chat-last-day',
          kind: 'chat',
          summary: 'Snoozed on last day',
          status: 'idle',
          snoozedUntil: '2027-01-10T14:00:00.000Z',
          updatedAt: '2026-11-30T00:00:00.000Z',
        },
      ] as unknown as Dashboard['chats'],
    });

    const result = buildFrameCalendar({
      request: month,
      sources,
      list,
      dashboard,
      theme: THEME,
      clock,
    });

    expect(result.items).toHaveLength(FRAME_CALENDAR_LIMITS.items);
    expect(result.items.slice(-5).map((item) => item.title)).toEqual([
      'Home event on last day',
      'Todo on last day',
      'Snoozed on last day',
      'Visor event on last day',
      'Google event on last day',
    ]);
    expect(result.items.filter((item) => item.kind === 'run')).toHaveLength(
      FRAME_CALENDAR_LIMITS.items - 5,
    );
  });

  it('drops all cron runs when real events already fill the item limit', () => {
    const events = Array.from({ length: FRAME_CALENDAR_LIMITS.items }, (_, index) => ({
      id: `event-${index}`,
      revision: 1,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      title: `Event ${String(index).padStart(3, '0')}`,
      body: '',
      time: {
        kind: 'all-day' as const,
        startDate: '2026-12-06',
        endDate: '2026-12-07',
      },
    }));

    const dashboard = baseDashboard({
      crons: [
        {
          id: 'cron-early',
          name: 'Early ping',
          enabled: true,
          schedule: { kind: 'interval', every: 6, unit: 'hours' },
          timeZone: 'UTC',
          nextRunAt: '2026-12-04T16:00:00.000Z',
          createdAt: '2026-12-01T00:00:00.000Z',
        },
      ] as unknown as Dashboard['crons'],
    });

    const result = buildFrameCalendar({
      request: WEEK,
      sources: { events, home: [] },
      list: { newEvents: 'pi', errors: [], calendars: [] },
      dashboard,
      theme: THEME,
      clock: CLOCK,
    });

    expect(result.items).toHaveLength(FRAME_CALENDAR_LIMITS.items);
    expect(result.items.every((item) => item.kind === 'event')).toBe(true);
  });

  it('answers a month from its six weeks and a later agenda without today', () => {
    const answer = (view: 'month' | 'agenda', day: string) =>
      buildFrameCalendar({
        request: frameCalendarRequest(view, day, 'UTC'),
        sources: { events: [], home: [] },
        list: { newEvents: 'pi', errors: [], calendars: [] },
        dashboard: baseDashboard(),
        theme: THEME,
        clock: CLOCK,
      });

    expect(answer('month', '2026-12-19')).toMatchObject({
      start: '2026-11-30',
      end: '2027-01-11',
      label: 'December 2026',
      anchors: { start: '2026-12-01', end: '2027-01-01' },
      showsToday: true,
    });
    expect(answer('agenda', '2026-12-10')).toMatchObject({
      start: '2026-12-10',
      end: '2026-12-17',
      label: 'Dec 10 to 16, 2026',
      anchors: { start: '2026-12-10', end: '2026-12-11' },
      showsToday: false,
    });
  });

  it('takes a known view and a real day', () => {
    const valid = (params: object) => z.safeParse(FrameCalendarParamsSchema, params).success;

    expect(valid({ view: 'week', day: '2026-12-04' })).toBe(true);
    expect(valid({ view: 'year', day: '2026-12-04' })).toBe(false);
    expect(valid({ view: 'month', day: '2026-02-30' })).toBe(false);
  });
});

const upcoming = { events: [], home: [] };

it("Today looks again once a calendar's first read is done", async () => {
  const answers = [
    fixtureDashboard({ upcoming: { ...upcoming, reading: true } }),
    fixtureDashboard({ upcoming }),
  ];

  const ranges: unknown[] = [];

  const settled = await todayDashboard(
    {
      dashboard: async () => answers.shift() ?? fixtureDashboard(),
      calendar: {
        read: async (range) => {
          ranges.push(range);

          return { events: [], home: [] };
        },
        calendars: async () => ({ calendars: [], newEvents: 'pi', errors: [] }),
      },
    },
    Date.parse('2026-11-12T15:00:00Z'),
  );

  expect(settled.upcoming).toEqual(upcoming);
  expect(ranges).toHaveLength(1);
});

it('a dashboard whose calendars answered is used at once', async () => {
  let reads = 0;

  const settled = await todayDashboard(
    {
      dashboard: async () => fixtureDashboard({ upcoming }),
      calendar: {
        read: async () => {
          reads++;

          return { events: [], home: [] };
        },
        calendars: async () => ({ calendars: [], newEvents: 'pi', errors: [] }),
      },
    },
    Date.now(),
  );

  expect(settled.upcoming).toEqual(upcoming);
  expect(reads).toBe(0);
});
