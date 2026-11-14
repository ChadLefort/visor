import {
  type CalendarDate,
  CalendarDateTime,
  fromDate,
  getDayOfWeek,
  toCalendarDate,
  toZoned,
} from '@internationalized/date';
import type { HeartbeatSettings, HeartbeatWindow } from '@visor/shared/heartbeat';

const MINUTE = 60_000;

type Hours = Pick<HeartbeatSettings, 'windows' | 'days' | 'timeZone'>;

// Days count from Sunday, which en-US weeks start on.
const onDay = (date: CalendarDate, days: Hours['days']) =>
  !days || days.includes(getDayOfWeek(date, 'en-US'));

const minutesOf = (time: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);

  return hour * 60 + minute;
};

export const currentWindow = (now: number, { windows, days, timeZone }: Hours) => {
  const zoned = fromDate(new Date(now), timeZone);
  const minutes = zoned.hour * 60 + zoned.minute;

  if (!onDay(toCalendarDate(zoned), days)) return undefined;

  return windows.find(
    (window) => minutesOf(window.start) <= minutes && minutes < minutesOf(window.end),
  );
};

const at = (date: CalendarDate, time: string, timeZone: string) => {
  const minutes = minutesOf(time);

  return toZoned(
    new CalendarDateTime(date.year, date.month, date.day, Math.floor(minutes / 60), minutes % 60),
    timeZone,
  )
    .toDate()
    .getTime();
};

/** When the next window opens after `now`, looking a week ahead; none without hours or days. */
export const nextWindowStart = (now: number, { windows, days, timeZone }: Hours) => {
  const today = toCalendarDate(fromDate(new Date(now), timeZone));
  const sorted = windows.toSorted((a, b) => a.start.localeCompare(b.start));

  for (let offset = 0; offset <= 7; offset++) {
    const date = today.add({ days: offset });

    if (!onDay(date, days)) continue;

    for (const window of sorted) {
      const start = at(date, window.start, timeZone);

      if (start > now) return start;
    }
  }

  return undefined;
};

const windowEnd = (now: number, window: HeartbeatWindow, timeZone: string) =>
  at(toCalendarDate(fromDate(new Date(now), timeZone)), window.end, timeZone);

/**
 * When to check next: a beat later while that's still inside the window, otherwise when the next
 * window opens. Overnight news waits for that first check and arrives together.
 */
export const nextBeat = (
  now: number,
  settings: Hours & Pick<HeartbeatSettings, 'everyMinutes'>,
) => {
  const window = currentWindow(now, settings);
  const later = now + settings.everyMinutes * MINUTE;

  if (window && later < windowEnd(now, window, settings.timeZone)) return later;

  return nextWindowStart(now, settings);
};
