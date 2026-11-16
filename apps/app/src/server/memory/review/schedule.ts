import {
  type CalendarDate,
  CalendarDateTime,
  fromDate,
  getDayOfWeek,
  toCalendarDate,
  toZoned,
} from '@internationalized/date';
import type { MemoryReviewSettings } from '@visor/shared/memory';

type When = Pick<MemoryReviewSettings, 'time' | 'days' | 'timeZone'>;

// Days count from Sunday, which en-US weeks start on.
const onDay = (date: CalendarDate, days: When['days']) =>
  !days || days.includes(getDayOfWeek(date, 'en-US'));

const at = (date: CalendarDate, time: string, timeZone: string) => {
  const [hour = 0, minute = 0] = time.split(':').map(Number);

  return toZoned(new CalendarDateTime(date.year, date.month, date.day, hour, minute), timeZone)
    .toDate()
    .getTime();
};

/**
 * When the review runs next after `now`, looking a week ahead; none without days. A time a clock
 * change skips runs just after it.
 */
export const nextReview = (now: number, { time, days, timeZone }: When) => {
  const today = toCalendarDate(fromDate(new Date(now), timeZone));

  for (let offset = 0; offset <= 7; offset++) {
    const date = today.add({ days: offset });

    if (!onDay(date, days)) continue;

    const next = at(date, time, timeZone);

    if (next > now) return next;
  }

  return undefined;
};
