import {
  DateFormatter,
  parseAbsolute,
  parseDate,
  startOfMonth,
  startOfWeek,
  toCalendarDate,
} from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import { DEFAULT_REMINDER } from '@visor/shared/calendar/calendar';
import type { CalendarEvent, Reminder } from '@visor/shared/calendar/calendar';
import { calendarKey } from '@visor/shared/calendar/calendar-sources';
import type {
  CalendarInfo,
  CalendarSources,
  GoogleCalendarEvent,
  HomeCalendarEvent,
} from '@visor/shared/calendar/calendar-sources';
import { PLANNED_KINDS } from '@visor/shared/calendar/planned';
import type { PlannedItem } from '@visor/shared/calendar/planned';

import { tryParse } from '~/web/shared/try-parse';

import { calendarLook } from './calendar-style';
import type { CalendarLook, Readable } from './calendar-style';

export type CalendarView = 'month' | 'week' | 'agenda';

export type CalendarItem =
  | {
      id: string;
      kind: 'event';
      title: string;
      day: string;
      at?: string;
      event: CalendarEvent;
      reminder?: Reminder;
    }
  | {
      id: string;
      kind: 'home';
      title: string;
      day: string;
      at?: string;
      event: HomeCalendarEvent;
      reminder?: Reminder;
      look: CalendarLook;
    }
  | {
      id: string;
      kind: 'google';
      title: string;
      day: string;
      at?: string;
      event: GoogleCalendarEvent;
      reminder?: Reminder;
      look: CalendarLook;
    }
  | PlannedItem;

export const ITEM_LABELS = {
  event: 'Event',
  home: 'Home Assistant',
  google: 'Google',
  todo: PLANNED_KINDS.todo.label,
  snoozed: PLANNED_KINDS.snoozed.label,
  run: PLANNED_KINDS.run.label,
} as const satisfies Record<CalendarItem['kind'], string>;

export const calendarRange = (date: CalendarDate, view: CalendarView) => {
  if (view === 'month') {
    const start = startOfWeek(startOfMonth(date), 'en-GB');

    return { start, end: start.add({ days: 42 }) };
  }

  const start = view === 'week' ? startOfWeek(date, 'en-GB') : date;

  return { start, end: start.add({ days: 7 }) };
};

export const daysInRange = (start: CalendarDate, end: CalendarDate) => {
  const days: CalendarDate[] = [];

  for (let day = start; day.compare(end) < 0; day = day.add({ days: 1 })) days.push(day);

  return days;
};

const instantDay = (at: string, zone: string) => toCalendarDate(parseAbsolute(at, zone)).toString();

// Every day an event covers, so one that runs past midnight or over days shows on each.
const eventDays = (
  time: CalendarEvent['time'] | HomeCalendarEvent['time'],
  days: CalendarDate[],
  zone: string,
) =>
  days.filter((day) =>
    time.kind === 'all-day'
      ? day.toString() >= time.startDate && day.toString() < time.endDate
      : day.toDate(zone).toISOString() < time.end &&
        day.add({ days: 1 }).toDate(zone).toISOString() > time.start,
  );

// An all-day event's default is the morning of, so any reminder of its own is worth showing.
const reminderMark = (
  { time, reminder }: CalendarEvent | HomeCalendarEvent | GoogleCalendarEvent,
  fallback: Reminder,
) => (reminder && (time.kind === 'all-day' || reminder !== fallback) ? reminder : undefined);

export const lookFinder = (calendars: CalendarInfo[], readable: Readable) => {
  const byKey = new Map(calendars.map((calendar) => [calendar.key, calendar]));

  return (source: 'home-assistant' | 'google', calendar: { id: string; name: string }) => {
    const key = calendarKey(source, calendar.id);

    return calendarLook(byKey.get(key) ?? { key, name: calendar.name }, readable);
  };
};

const eventItems = (
  {
    events,
    home,
    google = [],
    reminder = DEFAULT_REMINDER,
  }: Pick<CalendarSources, 'events' | 'home' | 'google' | 'reminder'>,
  days: CalendarDate[],
  zone: string,
  lookOf: ReturnType<typeof lookFinder>,
): CalendarItem[] => [
  ...events.flatMap((event) =>
    eventDays(event.time, days, zone).map((day): CalendarItem => ({
      id: `${event.id}:${day.toString()}`,
      kind: 'event',
      title: event.title,
      day: day.toString(),
      at: event.time.kind === 'timed' ? event.time.start : undefined,
      event,
      reminder: reminderMark(event, reminder),
    })),
  ),
  ...home.flatMap((event) =>
    eventDays(event.time, days, zone).map((day): CalendarItem => ({
      id: `${event.id}:${day.toString()}`,
      kind: 'home',
      title: event.title,
      day: day.toString(),
      at: event.time.kind === 'timed' ? event.time.start : undefined,
      event,
      reminder: reminderMark(event, reminder),
      look: lookOf('home-assistant', event.calendar),
    })),
  ),
  ...google.flatMap((event) =>
    eventDays(event.time, days, zone).map((day): CalendarItem => ({
      id: `${event.id}:${day.toString()}`,
      kind: 'google',
      title: event.title,
      day: day.toString(),
      at: event.time.kind === 'timed' ? event.time.start : undefined,
      event,
      reminder: reminderMark(event, reminder),
      look: lookOf('google', event.calendar),
    })),
  ),
];

export type EventItem = Extract<CalendarItem, { kind: 'event' | 'home' | 'google' }>;

export const externalLook = (item: CalendarItem) =>
  item.kind === 'home' || item.kind === 'google' ? item.look : undefined;

export const isEventItem = (item: CalendarItem): item is EventItem =>
  item.kind === 'event' || item.kind === 'home' || item.kind === 'google';

export const calendarItems = (
  sources: Pick<CalendarSources, 'events' | 'home' | 'google' | 'reminder'>,
  planned: PlannedItem[],
  start: CalendarDate,
  end: CalendarDate,
  zone: string,
  calendars: CalendarInfo[] = [],
  readable: Readable = (color) => color,
): CalendarItem[] => {
  const items = [
    ...eventItems(sources, daysInRange(start, end), zone, lookFinder(calendars, readable)),
    ...planned,
  ];

  return items
    .filter((item) => item.day >= start.toString() && item.day < end.toString())
    .sort(
      (a, b) =>
        a.day.localeCompare(b.day) ||
        (a.at ?? '').localeCompare(b.at ?? '') ||
        a.title.localeCompare(b.title),
    );
};

export const selectedDate = (value: string | undefined, fallback: CalendarDate) =>
  (value && tryParse(() => parseDate(value))) || fallback;

const continues = (item: CalendarItem, timeZone: string) =>
  Boolean(item.at && isEventItem(item) && instantDay(item.at, timeZone) < item.day);

export const clockTime = (at: string, timeZone: string) =>
  new DateFormatter('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(at));

export const itemTime = (item: CalendarItem, timeZone: string) => {
  if (!item.at) return 'All day';

  if (continues(item, timeZone)) return 'Continues';

  return clockTime(item.at, timeZone);
};

export const chipTime = (item: CalendarItem, timeZone: string) => {
  if (!item.at || continues(item, timeZone)) return undefined;

  const { hour, minute } = parseAbsolute(item.at, timeZone);
  const clock = `${hour % 12 || 12}${minute ? `:${String(minute).padStart(2, '0')}` : ''}`;

  return `${clock}${hour < 12 ? 'a' : 'p'}`;
};

const MONTH_DAY = new DateFormatter('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

const FULL_DAY = new DateFormatter('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
});

export const periodLabel = (date: CalendarDate, view: CalendarView) => {
  if (view === 'month') {
    return new DateFormatter('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      date.toDate('UTC'),
    );
  }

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
