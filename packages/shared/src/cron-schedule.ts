// Not croner: it finds a repeated time's first copy by stepping back exactly one hour, so a zone
// that shifts by half an hour runs it at the second, and it parses one-off times in the host's
// zone before moving them to the cron's. It also matches from `after`'s wall-clock time, so a
// skipped time the jump moved past `after` is lost and a repeated hour's gone first copy comes
// back. @internationalized/date resolves each wall-clock time in the cron's zone instead.
import {
  type CalendarDate,
  CalendarDateTime,
  endOfMonth,
  fromDate,
  getDayOfWeek,
  parseDateTime,
  toCalendarDate,
  toZoned,
} from '@internationalized/date';

import type { CronSchedule } from './crons';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

/** Every day of the week, counted from Sunday as `DAY_NAMES` is. */
export const EVERY_DAY = DAY_NAMES.map((_, day) => day);

const intervalMs = ({ every, unit }: Extract<CronSchedule, { kind: 'interval' }>) =>
  every * (unit === 'hours' ? HOUR : MINUTE);

const at = (date: CalendarDate, time: string, timeZone: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);

  // A time skipped by a DST change runs at the first valid time after it, and a repeated one at
  // its first occurrence.
  return toZoned(
    new CalendarDateTime(date.year, date.month, date.day, hour, minute),
    timeZone,
  ).toDate();
};

// A skipped time moves later, past any time the jump lands before, so each day takes its
// earliest run rather than the first in clock order.
const firstAfter = (dates: CalendarDate[], times: string[], timeZone: string, after: Date) => {
  for (const date of dates) {
    const runs = times.map((time) => at(date, time, timeZone)).filter((run) => run > after);

    if (runs.length) return new Date(Math.min(...runs.map((run) => run.getTime())));
  }

  return undefined;
};

/**
 * The first run strictly after `after`, or none for a one-off that has passed. Intervals count
 * from `anchor`, the run they follow, so a late wake-up doesn't shift the whole series. A time
 * skipped by a DST change runs at the first valid time after it, and a repeated one runs once.
 */
export const nextRun = (
  schedule: CronSchedule,
  timeZone: string,
  after: Date,
  anchor = after,
): Date | undefined => {
  const today = toCalendarDate(fromDate(after, timeZone));

  switch (schedule.kind) {
    case 'once': {
      const time = toZoned(parseDateTime(schedule.at), timeZone).toDate();

      return time > after ? time : undefined;
    }
    case 'weekly': {
      const dates = Array.from({ length: 8 }, (_, offset) => today.add({ days: offset })).filter(
        (date) => schedule.days.includes(getDayOfWeek(date, 'en-US')),
      );

      return firstAfter(dates, schedule.times, timeZone, after);
    }
    case 'monthly': {
      // Day 31 runs on the last day of shorter months, and days 29 and 30 on February's last day.
      const dates = Array.from({ length: 13 }, (_, offset) => {
        const month = today.set({ day: 1 }).add({ months: offset });

        return month.set({ day: Math.min(schedule.day, endOfMonth(month).day) });
      });

      return firstAfter(dates, schedule.times, timeZone, after);
    }
    case 'interval': {
      const period = intervalMs(schedule);
      const steps = Math.max(1, Math.floor((after.getTime() - anchor.getTime()) / period) + 1);

      return new Date(anchor.getTime() + steps * period);
    }
  }
};

export const nextRuns = (schedule: CronSchedule, timeZone: string, after: Date, count: number) => {
  const runs: Date[] = [];
  let next = nextRun(schedule, timeZone, after);

  while (next && runs.length < count) {
    runs.push(next);
    next = nextRun(schedule, timeZone, next);
  }

  return runs;
};

/** How late a run may start after downtime before it counts as missed. */
export const lateRunGrace = (schedule: CronSchedule) =>
  schedule.kind === 'interval' ? Math.min(HOUR, intervalMs(schedule) / 2) : HOUR;

const formatClock = (time: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);

  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
};

const list = (items: string[]) =>
  items.length < 3 ? items.join(' and ') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;

const describeDays = (days: number[]) => {
  const sorted = days.toSorted().join();

  if (sorted === '0,1,2,3,4,5,6') return 'Every day';

  if (sorted === '1,2,3,4,5') return 'Weekdays';

  if (sorted === '0,6') return 'Weekends';

  if (days.length === 1) return `${DAY_NAMES[days[0] ?? 0]}s`;

  return list(
    days
      .toSorted()
      .map((day) => DAY_NAMES[day]?.slice(0, 3))
      .filter((name): name is string => Boolean(name)),
  );
};

const ordinal = (day: number) => {
  const tens = day % 100;

  if (tens >= 11 && tens <= 13) return `${day}th`;

  return `${day}${{ 1: 'st', 2: 'nd', 3: 'rd' }[day % 10] ?? 'th'}`;
};

// One-off times are wall-clock in the cron's zone, so they format as UTC to stay unshifted.
const onceFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
});

const describeOnce = (value: string) => onceFormat.format(new Date(`${value}:00Z`));

export const describeSchedule = (schedule: CronSchedule) => {
  switch (schedule.kind) {
    case 'once':
      return `Once on ${describeOnce(schedule.at)}`;
    case 'weekly':
      return `${describeDays(schedule.days)} at ${list(schedule.times.toSorted().map(formatClock))}`;
    case 'monthly':
      return `Monthly on the ${ordinal(schedule.day)} at ${list(schedule.times.toSorted().map(formatClock))}`;
    case 'interval':
      return `Every ${schedule.every === 1 ? schedule.unit.slice(0, -1) : `${schedule.every} ${schedule.unit}`}`;
  }
};
