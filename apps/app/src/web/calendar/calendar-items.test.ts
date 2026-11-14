import { expect, it } from 'bun:test';

import { parseDate } from '@internationalized/date';

import { cronFixture } from '@/web/crons/sidebar-conversations.fixture';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { todo } from '@/web/todos/todo.fixture';

import {
  calendarItems,
  calendarRange,
  chipTime,
  periodLabel,
  scheduledRuns,
} from './calendar-items';
import { fixtureEvent } from './event.fixture';

it('imports calendar measurements without keeping a Bun process alive', async () => {
  const child = Bun.spawn(
    [
      process.execPath,
      '-e',
      `await import(${JSON.stringify(import.meta.dir + '/calendar-items.bench.ts')})`,
    ],
    { env: process.env, stdout: 'pipe', stderr: 'pipe', timeout: 2000 },
  );

  const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);

  expect(stderr).toBe('');
  expect(code).toBe(0);
});

it('shows all-day dates without shifting them across time zones', () => {
  const event = {
    ...fixtureEvent,
    time: { kind: 'all-day' as const, startDate: '2030-04-15', endDate: '2030-04-17' },
  };

  for (const zone of ['Pacific/Auckland', 'America/Los_Angeles']) {
    expect(
      calendarItems(
        { events: [event], home: [] },
        undefined,
        parseDate('2030-04-14'),
        parseDate('2030-04-18'),
        zone,
      ).map((item) => item.day),
    ).toEqual(['2030-04-15', '2030-04-16']);
  }
});

it('shows due to-dos and snoozes on wake day and omits completed to-dos', () => {
  const data = {
    ...dashboard,
    todos: [
      { ...todo, dueAt: '2030-04-16T01:00:00.000Z' },
      {
        ...todo,
        id: 'done',
        dueAt: '2030-04-16T01:00:00.000Z',
        completedAt: '2030-04-14T01:00:00.000Z',
      },
    ],
    chats: [{ ...generalTicket, key: 'chat-wake', snoozedUntil: '2030-04-16T02:00:00.000Z' }],
  };

  const items = calendarItems(
    { events: [], home: [] },
    data,
    parseDate('2030-04-15'),
    parseDate('2030-04-17'),
    'America/Los_Angeles',
  );

  expect(items.map(({ kind, day }) => ({ kind, day }))).toEqual([
    { kind: 'todo', day: '2030-04-15' },
    { kind: 'snoozed', day: '2030-04-15' },
  ]);
});

it('keeps interval previews anchored to the real scheduler next run', () => {
  const cron = {
    ...cronFixture,
    schedule: { kind: 'interval' as const, every: 1, unit: 'hours' as const },
    nextRunAt: '2030-04-15T09:23:00.000Z',
  };

  expect(
    scheduledRuns(cron, new Date('2030-04-15T09:00:00Z'), new Date('2030-04-15T11:00:00Z')).map(
      (at) => at.toISOString(),
    ),
  ).toEqual(['2030-04-15T09:23:00.000Z', '2030-04-15T10:23:00.000Z']);
  expect(
    scheduledRuns(cron, new Date('2030-04-15T10:00:00Z'), new Date('2030-04-15T11:00:00Z')).map(
      (at) => at.toISOString(),
    ),
  ).toEqual(['2030-04-15T10:23:00.000Z']);
});

it('collapses a day of frequent runs into one row and keeps a few runs as rows of their own', () => {
  const runs = (every: number) =>
    calendarItems(
      { events: [], home: [] },
      {
        ...dashboard,
        crons: [
          {
            ...cronFixture,
            schedule: { kind: 'interval', every, unit: 'hours' },
            nextRunAt: '2030-04-15T00:46:00.000Z',
          },
        ],
      },
      parseDate('2030-04-15'),
      parseDate('2030-04-17'),
      'UTC',
    ).flatMap((item) =>
      item.kind === 'run' ? [{ day: item.day, at: item.at, times: item.times }] : [],
    );

  const hourly = runs(1);

  expect(hourly.map(({ day, times }) => [day, times?.length])).toEqual([
    ['2030-04-15', 24],
    ['2030-04-16', 24],
  ]);
  expect([hourly[0]?.at, hourly[0]?.times?.at(-1)]).toEqual([
    '2030-04-15T00:46:00.000Z',
    '2030-04-15T23:46:00.000Z',
  ]);
  expect(runs(6).map(({ times }) => times)).toEqual(Array.from({ length: 8 }, () => undefined));
});

it('includes a spanning event but excludes its midnight end day', () => {
  const event = {
    ...fixtureEvent,
    time: {
      ...fixtureEvent.time,
      kind: 'timed' as const,
      timeZone: 'UTC',
      start: '2030-04-14T23:00:00.000Z',
      end: '2030-04-16T00:00:00.000Z',
    },
  };

  expect(
    calendarItems(
      { events: [event], home: [] },
      undefined,
      parseDate('2030-04-15'),
      parseDate('2030-04-17'),
      'UTC',
    ).map((item) => item.day),
  ).toEqual(['2030-04-15']);
  expect(calendarRange(parseDate('2030-04-17'), 'week').start.toString()).toBe('2030-04-15');
});

it('titles a month by name and a week or agenda by the days it covers', () => {
  expect(periodLabel(parseDate('2026-11-07'), 'month')).toBe('November 2026');
  expect(periodLabel(parseDate('2026-11-07'), 'week')).toBe('Nov 2 to 8, 2026');
  expect(periodLabel(parseDate('2026-11-27'), 'agenda')).toBe('Nov 27 to Dec 3, 2026');
  expect(periodLabel(parseDate('2026-12-30'), 'week')).toBe('Dec 28, 2026 to Jan 3, 2027');
});

it('gives month chips a short time, and none for all-day or continuing events', () => {
  const timed = (id: string, start: string, end: string) => ({
    ...fixtureEvent,
    id,
    title: id,
    time: { kind: 'timed' as const, start, end, timeZone: 'UTC' },
  });

  const items = calendarItems(
    {
      home: [],
      events: [
        timed('on the hour', '2030-04-15T09:00:00.000Z', '2030-04-15T10:00:00.000Z'),
        timed('half past', '2030-04-15T13:30:00.000Z', '2030-04-15T14:00:00.000Z'),
        timed('overnight', '2030-04-14T22:00:00.000Z', '2030-04-15T02:00:00.000Z'),
        {
          ...fixtureEvent,
          id: 'all day',
          title: 'all day',
          time: { kind: 'all-day', startDate: '2030-04-15', endDate: '2030-04-16' },
        },
      ],
    },
    undefined,
    parseDate('2030-04-15'),
    parseDate('2030-04-16'),
    'UTC',
  );

  expect(Object.fromEntries(items.map((item) => [item.title, chipTime(item, 'UTC')]))).toEqual({
    'on the hour': '9a',
    'half past': '1:30p',
    overnight: undefined,
    'all day': undefined,
  });
});

it("puts each Home Assistant event on its days, beside Visor's own, with its calendar", () => {
  const calendar = { id: 'calendar.family', name: 'Family' };

  const items = calendarItems(
    {
      events: [fixtureEvent],
      home: [
        {
          id: 'calendar.family|dentist|2030-04-15T14:00:00.000Z',
          calendar,
          title: 'Dentist',
          time: {
            kind: 'timed',
            start: '2030-04-15T14:00:00.000Z',
            end: '2030-04-15T15:00:00.000Z',
          },
        },
        {
          id: 'calendar.family|trip|2030-04-16',
          calendar,
          title: 'Trip',
          time: { kind: 'all-day', startDate: '2030-04-16', endDate: '2030-04-18' },
        },
      ],
    },
    undefined,
    parseDate('2030-04-15'),
    parseDate('2030-04-18'),
    'UTC',
  );

  const home = items.filter((item) => item.kind === 'home');

  expect(home.map(({ title, day }) => ({ title, day }))).toEqual([
    { title: 'Dentist', day: '2030-04-15' },
    { title: 'Trip', day: '2030-04-16' },
    { title: 'Trip', day: '2030-04-17' },
  ]);
  expect(home.map((item) => chipTime(item, 'UTC'))).toEqual(['2p', undefined, undefined]);
  expect(items.some((item) => item.kind === 'event')).toBe(true);
});

it('keeps every run of a cron at the shortest interval, a whole day of them', () => {
  const cron = {
    ...cronFixture,
    schedule: { kind: 'interval' as const, every: 5, unit: 'minutes' as const },
    nextRunAt: '2030-04-15T00:00:00.000Z',
  };

  expect(
    scheduledRuns(cron, new Date('2030-04-14T23:59:00Z'), new Date('2030-04-16T00:00:00Z')),
  ).toHaveLength(288);
});
