import { describe, expect, test } from 'bun:test';

import { describeSchedule, nextRun, nextRuns } from './cron-schedule';
import type { CronSchedule } from './crons';

const iso = (dates: Date[]) => dates.map((date) => date.toISOString());

describe('nextRun', () => {
  test('weekly times are wall-clock in the cron zone', () => {
    const schedule = {
      kind: 'weekly',
      days: [1, 3],
      times: ['14:30', '09:00'],
    } satisfies CronSchedule;

    const after = new Date('2026-11-02T13:00:00Z');

    expect(iso(nextRuns(schedule, 'America/New_York', after, 4))).toEqual([
      '2026-11-02T14:00:00.000Z',
      '2026-11-02T19:30:00.000Z',
      '2026-11-04T14:00:00.000Z',
      '2026-11-04T19:30:00.000Z',
    ]);
    expect(iso(nextRuns(schedule, 'Asia/Kolkata', after, 2))).toEqual([
      '2026-11-04T03:30:00.000Z',
      '2026-11-04T09:00:00.000Z',
    ]);
  });

  test('a run is strictly after the time given', () => {
    const schedule = {
      kind: 'weekly',
      days: [1],
      times: ['09:00', '09:30'],
    } satisfies CronSchedule;

    expect(nextRun(schedule, 'UTC', new Date('2026-11-02T09:00:00Z'))?.toISOString()).toBe(
      '2026-11-02T09:30:00.000Z',
    );
  });

  test('monthly days past the end of a month run on its last day', () => {
    const after = new Date('2027-01-15T00:00:00Z');
    const times = ['09:00'];

    expect(iso(nextRuns({ kind: 'monthly', day: 31, times }, 'UTC', after, 3))).toEqual([
      '2027-01-31T09:00:00.000Z',
      '2027-02-28T09:00:00.000Z',
      '2027-03-31T09:00:00.000Z',
    ]);
    expect(iso(nextRuns({ kind: 'monthly', day: 30, times }, 'UTC', after, 3))).toEqual([
      '2027-01-30T09:00:00.000Z',
      '2027-02-28T09:00:00.000Z',
      '2027-03-30T09:00:00.000Z',
    ]);
    expect(
      iso(nextRuns({ kind: 'monthly', day: 29, times }, 'UTC', new Date('2028-02-01Z'), 2)),
    ).toEqual(['2028-02-29T09:00:00.000Z', '2028-03-29T09:00:00.000Z']);
  });

  test('a time skipped by spring forward runs at the first valid time after it', () => {
    const schedule = {
      kind: 'weekly',
      days: [0, 1, 2, 3, 4, 5, 6],
      times: ['02:30'],
    } satisfies CronSchedule;

    // New York skips 2:00 to 3:00 on March 8, 2026.
    expect(
      iso(nextRuns(schedule, 'America/New_York', new Date('2026-03-07T12:00:00Z'), 2)),
    ).toEqual(['2026-03-08T07:30:00.000Z', '2026-03-09T06:30:00.000Z']);

    // Lord Howe moves only half an hour, from 2:00 to 2:30 on October 4, 2026.
    expect(
      iso(
        nextRuns(
          { kind: 'weekly', days: [0, 1], times: ['02:15'] },
          'Australia/Lord_Howe',
          new Date('2026-10-03T00:00:00Z'),
          2,
        ),
      ),
    ).toEqual(['2026-10-03T15:45:00.000Z', '2026-10-04T15:15:00.000Z']);
  });

  test('a time repeated by fall back runs once, at its first occurrence', () => {
    const schedule = { kind: 'weekly', days: [0, 1], times: ['01:30'] } satisfies CronSchedule;

    // New York repeats 1:00 to 2:00 on November 1, 2026.
    expect(
      iso(nextRuns(schedule, 'America/New_York', new Date('2026-10-31T12:00:00Z'), 2)),
    ).toEqual(['2026-11-01T05:30:00.000Z', '2026-11-02T06:30:00.000Z']);
  });

  test('a one-off runs once at its wall-clock time and not after', () => {
    const schedule = { kind: 'once', at: '2026-12-01T09:00' } satisfies CronSchedule;

    expect(iso(nextRuns(schedule, 'Europe/London', new Date('2026-11-02T00:00:00Z'), 3))).toEqual([
      '2026-12-01T09:00:00.000Z',
    ]);
    expect(nextRun(schedule, 'America/New_York', new Date('2026-12-01T14:00:00Z'))).toBeUndefined();
    expect(
      nextRun(
        { kind: 'once', at: '2026-03-08T02:30' },
        'America/New_York',
        new Date('2026-03-01Z'),
      ),
    ).toEqual(new Date('2026-03-08T07:30:00Z'));
  });

  test('intervals count from the run they follow', () => {
    const schedule = { kind: 'interval', every: 30, unit: 'minutes' } satisfies CronSchedule;
    const anchor = new Date('2026-11-02T10:00:00Z');

    expect(nextRun(schedule, 'UTC', new Date('2026-11-02T11:10:00Z'), anchor)?.toISOString()).toBe(
      '2026-11-02T11:30:00.000Z',
    );
    expect(nextRun(schedule, 'UTC', anchor)?.toISOString()).toBe('2026-11-02T10:30:00.000Z');
  });
});

describe('nextRun across daylight saving changes', () => {
  // Each change on a Sunday in 2026, a time it skips or repeats, and where that time runs: on the
  // day (shifted when skipped, the first copy when repeated), then a day, week and month on.
  // `inside` is the change itself, inside the gap or the repeated hour's second copy.
  const changes = [
    {
      zone: 'America/New_York',
      change: 'skip',
      day: '2026-03-08',
      time: '02:30',
      before: '2026-03-08T05:00:00Z',
      inside: '2026-03-08T07:00:00Z',
      past: '2026-03-08T10:00:00Z',
      runs: ['2026-03-08T07:30', '2026-03-09T06:30', '2026-03-15T06:30', '2026-04-08T06:30'],
    },
    {
      zone: 'America/New_York',
      change: 'repeat',
      day: '2026-11-01',
      time: '01:30',
      before: '2026-11-01T03:00:00Z',
      inside: '2026-11-01T06:00:00Z',
      past: '2026-11-01T09:00:00Z',
      runs: ['2026-11-01T05:30', '2026-11-02T06:30', '2026-11-08T06:30', '2026-12-01T06:30'],
    },
    {
      zone: 'Europe/London',
      change: 'skip',
      day: '2026-03-29',
      time: '01:30',
      before: '2026-03-28T23:00:00Z',
      inside: '2026-03-29T01:00:00Z',
      past: '2026-03-29T04:00:00Z',
      runs: ['2026-03-29T01:30', '2026-03-30T00:30', '2026-04-05T00:30', '2026-04-29T00:30'],
    },
    {
      zone: 'Europe/London',
      change: 'repeat',
      day: '2026-10-25',
      time: '01:30',
      before: '2026-10-24T22:00:00Z',
      inside: '2026-10-25T01:00:00Z',
      past: '2026-10-25T04:00:00Z',
      runs: ['2026-10-25T00:30', '2026-10-26T01:30', '2026-11-01T01:30', '2026-11-25T01:30'],
    },
    {
      zone: 'Australia/Sydney',
      change: 'repeat',
      day: '2026-04-05',
      time: '02:30',
      before: '2026-04-04T12:00:00Z',
      inside: '2026-04-04T16:00:00Z',
      past: '2026-04-04T19:00:00Z',
      runs: ['2026-04-04T15:30', '2026-04-05T16:30', '2026-04-11T16:30', '2026-05-04T16:30'],
    },
    {
      zone: 'Australia/Sydney',
      change: 'skip',
      day: '2026-10-04',
      time: '02:30',
      before: '2026-10-03T12:00:00Z',
      inside: '2026-10-03T16:00:00Z',
      past: '2026-10-03T19:00:00Z',
      runs: ['2026-10-03T16:30', '2026-10-04T15:30', '2026-10-10T15:30', '2026-11-03T15:30'],
    },
    // Adelaide sits on a half-hour offset.
    {
      zone: 'Australia/Adelaide',
      change: 'repeat',
      day: '2026-04-05',
      time: '02:30',
      before: '2026-04-04T12:00:00Z',
      inside: '2026-04-04T16:30:00Z',
      past: '2026-04-04T19:00:00Z',
      runs: ['2026-04-04T16:00', '2026-04-05T17:00', '2026-04-11T17:00', '2026-05-04T17:00'],
    },
    {
      zone: 'Australia/Adelaide',
      change: 'skip',
      day: '2026-10-04',
      time: '02:30',
      before: '2026-10-03T12:00:00Z',
      inside: '2026-10-03T16:30:00Z',
      past: '2026-10-03T19:00:00Z',
      runs: ['2026-10-03T17:00', '2026-10-04T16:00', '2026-10-10T16:00', '2026-11-03T16:00'],
    },
    // Lord Howe moves only half an hour, so its repeated copy is 30 minutes after the first.
    {
      zone: 'Australia/Lord_Howe',
      change: 'repeat',
      day: '2026-04-05',
      time: '01:45',
      before: '2026-04-04T12:00:00Z',
      inside: '2026-04-04T15:00:00Z',
      past: '2026-04-04T18:00:00Z',
      runs: ['2026-04-04T14:45', '2026-04-05T15:15', '2026-04-11T15:15', '2026-05-04T15:15'],
    },
  ] as const;

  const run = (date: Date | undefined) => date?.toISOString().slice(0, 16);

  for (const { zone, change, day, time, before, inside, past, runs } of changes) {
    const [onTheDay, nextDay, nextWeek, nextMonth] = runs;

    const schedules = [
      {
        schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6], times: [time] },
        next: nextDay,
      },
      { schedule: { kind: 'weekly', days: [0], times: [time] }, next: nextWeek },
      { schedule: { kind: 'monthly', day: Number(day.slice(8)), times: [time] }, next: nextMonth },
      { schedule: { kind: 'once', at: `${day}T${time}` }, next: undefined },
    ] satisfies { schedule: CronSchedule; next: string | undefined }[];

    describe(`${zone} ${change}s ${time} on ${day}`, () => {
      for (const { schedule, next } of schedules) {
        test(`${schedule.kind === 'weekly' ? `${schedule.days.length}-day` : schedule.kind} runs once and in order`, () => {
          expect(run(nextRun(schedule, zone, new Date(before)))).toBe(onTheDay);
          expect(run(nextRun(schedule, zone, new Date(inside)))).toBe(
            change === 'skip' ? onTheDay : next,
          );
          expect(run(nextRun(schedule, zone, new Date(past)))).toBe(next);

          expect(nextRuns(schedule, zone, new Date(before), 2).map(run)).toEqual(
            [onTheDay, next].filter(Boolean),
          );
        });
      }

      test('an interval keeps its spacing through the change', () => {
        const start = new Date(before).getTime();

        const series = nextRuns(
          { kind: 'interval', every: 30, unit: 'minutes' },
          zone,
          new Date(before),
          16,
        );

        expect(series.map((date) => (date.getTime() - start) / 60_000)).toEqual(
          Array.from({ length: 16 }, (_, index) => (index + 1) * 30),
        );
        expect(series.at(-1)?.getTime()).toBeGreaterThan(new Date(past).getTime());
      });
    });
  }

  test('a skipped time that lands after a later time on the same day runs after it', () => {
    const schedule = {
      kind: 'weekly',
      days: [0],
      times: ['02:30', '03:15'],
    } satisfies CronSchedule;

    expect(
      iso(nextRuns(schedule, 'America/New_York', new Date('2026-03-08T07:00:00Z'), 3)),
    ).toEqual(['2026-03-08T07:15:00.000Z', '2026-03-08T07:30:00.000Z', '2026-03-15T06:30:00.000Z']);
  });
});

test.each<[CronSchedule, string]>([
  [{ kind: 'weekly', days: [3, 0, 1, 2, 4, 5, 6], times: ['07:00'] }, 'Every day at 7:00 AM'],
  [{ kind: 'weekly', days: [5, 1, 2, 3, 4], times: ['09:00'] }, 'Weekdays at 9:00 AM'],
  [
    { kind: 'weekly', days: [5, 4, 3, 2, 1], times: ['17:30', '07:00'] },
    'Weekdays at 7:00 AM and 5:30 PM',
  ],
  [{ kind: 'weekly', days: [0, 6], times: ['18:30', '07:05'] }, 'Weekends at 7:05 AM and 6:30 PM'],
  [{ kind: 'weekly', days: [2], times: ['00:05'] }, 'Tuesdays at 12:05 AM'],
  [{ kind: 'weekly', days: [3, 1], times: ['13:00'] }, 'Mon and Wed at 1:00 PM'],
  [
    { kind: 'weekly', days: [5, 1, 3], times: ['23:59', '09:00', '12:00'] },
    'Mon, Wed, and Fri at 9:00 AM, 12:00 PM, and 11:59 PM',
  ],
  [{ kind: 'monthly', day: 1, times: ['09:00'] }, 'Monthly on the 1st at 9:00 AM'],
  [{ kind: 'monthly', day: 2, times: ['09:00'] }, 'Monthly on the 2nd at 9:00 AM'],
  [{ kind: 'monthly', day: 3, times: ['09:00'] }, 'Monthly on the 3rd at 9:00 AM'],
  [{ kind: 'monthly', day: 11, times: ['09:00'] }, 'Monthly on the 11th at 9:00 AM'],
  [{ kind: 'monthly', day: 12, times: ['09:00'] }, 'Monthly on the 12th at 9:00 AM'],
  [{ kind: 'monthly', day: 13, times: ['09:00'] }, 'Monthly on the 13th at 9:00 AM'],
  [{ kind: 'monthly', day: 22, times: ['00:00'] }, 'Monthly on the 22nd at 12:00 AM'],
  [
    { kind: 'monthly', day: 31, times: ['18:00', '06:00'] },
    'Monthly on the 31st at 6:00 AM and 6:00 PM',
  ],
  [{ kind: 'interval', every: 15, unit: 'minutes' }, 'Every 15 minutes'],
  [{ kind: 'interval', every: 1, unit: 'hours' }, 'Every hour'],
  [{ kind: 'interval', every: 6, unit: 'hours' }, 'Every 6 hours'],
])('%j reads as %s', (schedule, summary) => {
  expect(describeSchedule(schedule)).toBe(summary);
});
