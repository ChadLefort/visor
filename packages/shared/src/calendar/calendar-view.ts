import {
  DateFormatter,
  isSameMonth,
  parseAbsolute,
  startOfMonth,
  startOfWeek,
} from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import * as z from 'zod/mini';

export const CalendarViewSchema = z.enum(['month', 'week', 'agenda']);

export type CalendarView = z.infer<typeof CalendarViewSchema>;

export const calendarRange = (date: CalendarDate, view: CalendarView) => {
  if (view === 'month') {
    const start = startOfWeek(startOfMonth(date), 'en-GB');

    return { start, end: start.add({ days: 42 }) };
  }

  const start = view === 'week' ? startOfWeek(date, 'en-GB') : date;

  return { start, end: start.add({ days: 7 }) };
};

export const showsDay = (day: CalendarDate, date: CalendarDate, view: CalendarView) => {
  if (view === 'month') return isSameMonth(day, date);

  const { start, end } = calendarRange(date, view);

  return day.compare(start) >= 0 && day.compare(end) < 0;
};

export const chipTime = (at: string | undefined, continues: boolean, timeZone: string) => {
  if (!at || continues) return undefined;

  const { hour, minute } = parseAbsolute(at, timeZone);
  const clock = `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}`;

  return `${clock}${hour < 12 ? 'a' : 'p'}`;
};

const MONTH_YEAR = new DateFormatter('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

const MONTH_DAY = new DateFormatter('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const FULL_DAY = new DateFormatter('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

export const periodLabel = (date: CalendarDate, view: CalendarView) => {
  if (view === 'month') return MONTH_YEAR.format(date.toDate('UTC'));

  const { start } = calendarRange(date, view);
  const last = start.add({ days: 6 });
  const from = start.toDate('UTC');
  const to = last.toDate('UTC');

  if (start.year !== last.year) return `${FULL_DAY.format(from)} to ${FULL_DAY.format(to)}`;

  if (start.month !== last.month) {
    return `${MONTH_DAY.format(from)} to ${MONTH_DAY.format(to)}, ${last.year}`;
  }

  return `${MONTH_DAY.format(from)} to ${last.day}, ${last.year}`;
};
