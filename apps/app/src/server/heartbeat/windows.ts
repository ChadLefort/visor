import { fromDate, getDayOfWeek, toCalendarDate } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import { nextRun, wallClock } from '@visor/shared/crons/cron-schedule';
import type { HeartbeatSettings, HeartbeatWindow } from '@visor/shared/crons/heartbeat';

const MINUTE = 60_000;
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];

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

export const nextWindowStart = (now: number, { windows, days = EVERY_DAY, timeZone }: Hours) =>
  nextRun(
    { kind: 'weekly', days, times: windows.map(({ start }) => start) },
    timeZone,
    new Date(now),
  )?.getTime();

const windowEnd = (now: number, window: HeartbeatWindow, timeZone: string) =>
  wallClock(toCalendarDate(fromDate(new Date(now), timeZone)), window.end, timeZone).getTime();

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
