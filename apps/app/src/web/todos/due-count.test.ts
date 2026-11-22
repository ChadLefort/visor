import { afterEach, expect, it } from 'bun:test';

import { groupTodos } from '@visor/shared/todo-groups';

import { dueTodayCount } from './due-count';

const zone = process.env.TZ;

afterEach(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

// Noon on April 15th in New York, already the 16th in Tokyo.
const NOW = new Date('2030-04-15T16:00:00.000Z');

const todos = [
  { id: 'overdue', dueAt: '2030-04-10T09:00:00.000Z' },
  { id: 'this-morning', dueAt: '2030-04-15T13:00:00.000Z' },
  // 23:59 on the 15th in New York.
  { id: 'tonight', dueAt: '2030-04-16T03:59:00.000Z' },
  // Midnight starting the 16th in New York.
  { id: 'tomorrow', dueAt: '2030-04-16T04:00:00.000Z' },
  { id: 'someday' },
  { id: 'done', dueAt: '2030-04-15T13:00:00.000Z', completedAt: '2030-04-15T13:30:00.000Z' },
];

it('counts open todos due by the end of the day, overdue ones too, and not undated or done ones', () => {
  process.env.TZ = 'America/New_York';

  expect(dueTodayCount(todos, NOW)).toBe(3);
  expect(dueTodayCount(undefined, NOW)).toBe(0);
});

it('ends the day where this device is', () => {
  process.env.TZ = 'Asia/Tokyo';

  // It's already the 16th, so tomorrow's midnight in New York has passed too.
  expect(dueTodayCount(todos, NOW)).toBe(4);

  process.env.TZ = 'UTC';

  // Still the 15th, ending four hours before New York's.
  expect(dueTodayCount(todos, NOW)).toBe(2);
});

it('counts a repeating todo by the occurrence it shows, once', () => {
  process.env.TZ = 'America/New_York';

  const repeat = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], times: ['09:00'] } as const;

  // Today's occurrence, and another series whose next one is the day after tomorrow.
  const series = [
    { id: 'today', dueAt: '2030-04-15T13:00:00.000Z', timeZone: 'America/New_York', repeat },
    { id: 'later', dueAt: '2030-04-17T13:00:00.000Z', timeZone: 'America/New_York', repeat },
  ];

  expect(dueTodayCount(series, NOW)).toBe(1);
});

it('agrees with the Todos page’s Today group', () => {
  for (const timeZone of ['America/New_York', 'UTC', 'Asia/Tokyo', 'Pacific/Kiritimati']) {
    process.env.TZ = timeZone;

    expect(dueTodayCount(todos, NOW)).toBe(groupTodos(todos, timeZone, NOW).today.length);
  }
});
