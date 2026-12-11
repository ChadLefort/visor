import { DateFormatter, parseDate } from '@internationalized/date';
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
import {
  daysInRange,
  dayWindows,
  eventDays,
  instantDay,
  shownReminder,
} from '@visor/shared/calendar/calendar-view';
import type { DayWindow } from '@visor/shared/calendar/calendar-view';
import { PLANNED_KINDS } from '@visor/shared/calendar/planned';
import type { PlannedItem } from '@visor/shared/calendar/planned';

import { tryParse } from '~/web/shared/try-parse';

import { calendarLook } from './calendar-style';
import type { CalendarLook, Readable } from './calendar-style';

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

export const lookFinder = (calendars: CalendarInfo[], readable: Readable) => {
  const byKey = new Map(calendars.map((calendar) => [calendar.key, calendar]));
  const looks = new Map<string, CalendarLook>();

  return (source: 'home-assistant' | 'google', calendar: { id: string; name: string }) => {
    const key = calendarKey(source, calendar.id);
    const cached = looks.get(key);

    if (cached) return cached;

    const look = calendarLook(byKey.get(key) ?? { key, name: calendar.name }, readable);

    looks.set(key, look);

    return look;
  };
};

const eventItems = (
  {
    events,
    home,
    google = [],
    reminder = DEFAULT_REMINDER,
  }: Pick<CalendarSources, 'events' | 'home' | 'google' | 'reminder'>,
  windows: readonly DayWindow[],
  lookOf: ReturnType<typeof lookFinder>,
): CalendarItem[] => {
  const onDays = (event: CalendarEvent | HomeCalendarEvent | GoogleCalendarEvent) =>
    eventDays(event.time, windows).map(({ key }) => ({
      id: `${event.id}:${key}`,
      title: event.title,
      day: key,
      at: event.time.kind === 'timed' ? event.time.start : undefined,
      reminder: shownReminder(event.time, event.reminder, reminder),
    }));

  return [
    ...events.flatMap((event) =>
      onDays(event).map((item): CalendarItem => ({ ...item, kind: 'event', event })),
    ),
    ...home.flatMap((event) => {
      const look = lookOf('home-assistant', event.calendar);

      return onDays(event).map((item): CalendarItem => ({ ...item, kind: 'home', event, look }));
    }),
    ...google.flatMap((event) => {
      const look = lookOf('google', event.calendar);

      return onDays(event).map((item): CalendarItem => ({ ...item, kind: 'google', event, look }));
    }),
  ];
};

export type EventItem = Extract<CalendarItem, { kind: 'event' | 'home' | 'google' }>;

export const externalLook = (item: CalendarItem) =>
  item.kind === 'home' || item.kind === 'google' ? item.look : undefined;

export const isEventItem = (item: CalendarItem): item is EventItem =>
  item.kind === 'event' || item.kind === 'home' || item.kind === 'google';

const compareAscii = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const calendarItems = (
  sources: Pick<CalendarSources, 'events' | 'home' | 'google' | 'reminder'>,
  planned: PlannedItem[],
  start: CalendarDate,
  end: CalendarDate,
  zone: string,
  calendars: CalendarInfo[] = [],
  readable: Readable = (color) => color,
): CalendarItem[] => {
  const startKey = start.toString();
  const endKey = end.toString();
  const windows = dayWindows(daysInRange(start, end), zone);

  const items = [
    ...eventItems(sources, windows, lookFinder(calendars, readable)),
    ...planned.filter((item) => item.day >= startKey && item.day < endKey),
  ];

  return items.sort(
    (a, b) =>
      compareAscii(a.day, b.day) ||
      compareAscii(a.at ?? '', b.at ?? '') ||
      a.title.localeCompare(b.title),
  );
};

export const selectedDate = (value: string | undefined, fallback: CalendarDate) =>
  (value && tryParse(() => parseDate(value))) || fallback;

export const continues = (item: CalendarItem, timeZone: string) =>
  Boolean(item.at && isEventItem(item) && instantDay(item.at, timeZone) < item.day);

export const clockTime = (at: string, timeZone: string) =>
  new DateFormatter('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(at));

export const itemTime = (item: CalendarItem, timeZone: string) => {
  if (!item.at) return 'All day';

  if (continues(item, timeZone)) return 'Continues';

  return clockTime(item.at, timeZone);
};
