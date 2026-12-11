import {
  DateFormatter,
  isSameMonth,
  parseAbsolute,
  startOfMonth,
  startOfWeek,
  toCalendarDate,
} from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import * as z from 'zod/mini';

import type { CalendarEvent, Reminder } from './calendar';
import type { HomeCalendarEvent } from './calendar-sources';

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

export const daysInRange = (start: CalendarDate, end: CalendarDate) => {
  const days: CalendarDate[] = [];

  for (let day = start; day.compare(end) < 0; day = day.add({ days: 1 })) days.push(day);

  return days;
};

export const instantDay = (at: string, timeZone: string) =>
  toCalendarDate(parseAbsolute(at, timeZone)).toString();

type EventTime = CalendarEvent['time'] | HomeCalendarEvent['time'];

export type DayWindow = {
  day: CalendarDate;
  key: string;
  start: string;
  end: string;
};

export const dayWindows = (days: readonly CalendarDate[], timeZone: string): DayWindow[] => {
  const last = days.at(-1);

  if (!last) return [];

  const starts = days.map((day) => day.toDate(timeZone).toISOString());
  const after = last.add({ days: 1 }).toDate(timeZone).toISOString();

  return days.map((day, index) => {
    const next = days[index + 1];
    const contiguous = next !== undefined && day.add({ days: 1 }).compare(next) === 0;

    return {
      day,
      key: day.toString(),
      start: starts[index] ?? '',
      end: contiguous
        ? (starts[index + 1] ?? after)
        : index === days.length - 1
          ? after
          : day.add({ days: 1 }).toDate(timeZone).toISOString(),
    };
  });
};

// Every day an event covers, so one that runs past midnight or over days shows on each.
export const eventDays = (time: EventTime, windows: readonly DayWindow[]) =>
  windows.filter((window) =>
    time.kind === 'all-day'
      ? window.key >= time.startDate && window.key < time.endDate
      : window.start < time.end && window.end > time.start,
  );

// An all-day event's default is the morning of, so any reminder of its own is worth showing.
export const shownReminder = (
  time: EventTime,
  reminder: Reminder | undefined,
  fallback: Reminder,
) => (reminder && (time.kind === 'all-day' || reminder !== fallback) ? reminder : undefined);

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
