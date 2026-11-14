import {
  type CalendarDate,
  DateFormatter,
  parseAbsolute,
  parseDate,
  startOfMonth,
  startOfWeek,
  toCalendarDate,
} from '@internationalized/date';
import { type CalendarEvent, DEFAULT_REMINDER, type Reminder } from '@visor/shared/calendar';
import {
  type CalendarInfo,
  calendarKey,
  type CalendarSources,
  type GoogleCalendarEvent,
  type HomeCalendarEvent,
} from '@visor/shared/calendar-sources';
import { describeSchedule, nextRun } from '@visor/shared/cron-schedule';
import { type Cron, MIN_INTERVAL_MINUTES } from '@visor/shared/crons';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import type { Todo } from '@visor/shared/todo-list';
import type { Ticket } from '@visor/shared/types';

import { tryParse } from '@/web/shared/try-parse';

import { type CalendarLook, calendarLook, type Readable } from './calendar-style';

export type CalendarView = 'month' | 'week' | 'agenda';

export type CalendarItem =
  | {
      id: string;
      kind: 'event';
      title: string;
      day: string;
      at?: string;
      event: CalendarEvent;
      /** The event's own reminder, when it isn't the default. */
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
  | { id: string; kind: 'todo'; title: string; day: string; at: string; todo: Todo }
  | { id: string; kind: 'snoozed'; title: string; day: string; at: string; conversation: Ticket }
  | {
      id: string;
      kind: 'run';
      title: string;
      day: string;
      at: string;
      cron: Cron;
      /** Every run that day, when there are too many for a row each. */
      times?: string[];
    };

export const ITEM_LABELS = {
  event: 'Event',
  home: 'Home Assistant',
  google: 'Google',
  todo: 'Due to-do',
  snoozed: 'Wakes',
  run: 'Agent run',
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

// Every run a day can hold at the shortest interval, so a busy cron's count and times stay whole.
const MOST_RUNS_A_DAY = Math.ceil((24 * 60) / MIN_INTERVAL_MINUTES) + 1;

export const scheduledRuns = (cron: Cron, after: Date, end: Date) => {
  const anchor = new Date(cron.nextRunAt ?? cron.createdAt);
  const runs: Date[] = [];
  let next =
    cron.schedule.kind === 'interval' && anchor > after
      ? anchor
      : nextRun(cron.schedule, cron.timeZone, after, anchor);

  while (next && next < end && runs.length < MOST_RUNS_A_DAY) {
    runs.push(next);
    next = nextRun(cron.schedule, cron.timeZone, next, anchor);
  }

  return runs;
};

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

/** Each calendar's look by its source and id; one the list doesn't know yet goes by its name. */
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
      id: `${event.id}:${day}`,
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
      id: `${event.id}:${day}`,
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
      id: `${event.id}:${day}`,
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

/** The look of a Home Assistant or Google event's calendar; Visor's own items go by their kind. */
export const externalLook = (item: CalendarItem) =>
  item.kind === 'home' || item.kind === 'google' ? item.look : undefined;

/** An event from any calendar, rather than a to-do, a wake time or an agent run. */
export const isEventItem = (item: CalendarItem): item is EventItem =>
  item.kind === 'event' || item.kind === 'home' || item.kind === 'google';

const dueTodoItems = (todos: Todo[], zone: string): CalendarItem[] => {
  const items: CalendarItem[] = [];

  for (const todo of todos) {
    if (todo.dueAt && !todo.completedAt)
      items.push({
        id: todo.id,
        kind: 'todo',
        title: todo.title,
        day: instantDay(todo.dueAt, zone),
        at: todo.dueAt,
        todo,
      });
  }

  return items;
};

const snoozedItems = (conversations: Ticket[], zone: string): CalendarItem[] => {
  const items: CalendarItem[] = [];
  const seen = new Set<string>();

  for (const conversation of conversations) {
    if (!conversation.snoozedUntil || seen.has(conversation.key)) continue;

    seen.add(conversation.key);
    items.push({
      id: conversation.key,
      kind: 'snoozed',
      title: conversation.summary,
      day: instantDay(conversation.snoozedUntil, zone),
      at: conversation.snoozedUntil,
      conversation,
    });
  }

  return items;
};

// More runs than this in a day share one row, which lists their times.
const RUNS_PER_DAY = 4;

// Runs a day at a time, so a cron that runs hourly shows on every day of a month, not the first few.
const scheduledItems = (
  crons: Cron[],
  start: CalendarDate,
  end: CalendarDate,
  zone: string,
): CalendarItem[] => {
  const items: CalendarItem[] = [];
  const now = Date.now() - 1;

  for (const cron of crons) {
    if (!cron.enabled) continue;

    for (const day of daysInRange(start, end)) {
      const from = new Date(Math.max(day.toDate(zone).getTime() - 1, now));

      const times = scheduledRuns(cron, from, day.add({ days: 1 }).toDate(zone)).map((at) =>
        at.toISOString(),
      );

      const [first] = times;
      const shared = { kind: 'run', title: cron.name, day: day.toString(), cron } as const;

      if (first && times.length > RUNS_PER_DAY)
        items.push({ ...shared, id: `${cron.id}:${day}`, at: first, times });
      else for (const at of times) items.push({ ...shared, id: `${cron.id}:${at}`, at });
    }
  }

  return items;
};

export const calendarItems = (
  sources: Pick<CalendarSources, 'events' | 'home' | 'google' | 'reminder'>,
  dashboard: Dashboard | undefined,
  start: CalendarDate,
  end: CalendarDate,
  zone: string,
  /** Every calendar Visor can see, for each one's color and icon. */
  calendars: CalendarInfo[] = [],
  readable: Readable = (color) => color,
): CalendarItem[] => {
  const items = [
    ...eventItems(sources, daysInRange(start, end), zone, lookFinder(calendars, readable)),
    ...dueTodoItems(dashboard?.todos ?? [], zone),
    ...snoozedItems(conversationsOf(dashboard), zone),
    ...scheduledItems(dashboard?.crons ?? [], start, end, zone),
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

// An event that started on an earlier day.
const continues = (item: CalendarItem, timeZone: string) =>
  Boolean(item.at && isEventItem(item) && instantDay(item.at, timeZone) < item.day);

export const clockTime = (at: string, timeZone: string) =>
  new DateFormatter('en-US', { hour: 'numeric', minute: '2-digit', timeZone }).format(new Date(at));

export const itemTime = (item: CalendarItem, timeZone: string) => {
  if (!item.at) return 'All day';

  if (continues(item, timeZone)) return 'Continues';

  return clockTime(item.at, timeZone);
};

/** A day's collapsed runs, like Every hour, 24 runs. */
export const runsLabel = (cron: Cron, times: string[]) =>
  `${cron.schedule.kind === 'interval' ? `${describeSchedule(cron.schedule)}, ` : ''}${times.length} runs`;

/**
 * A month cell's short time, like 1p or 9:30a, so the title keeps the room; none for all-day or
 * continuing items.
 */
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

/** The toolbar's title: the month, or the days a week or agenda covers, like Nov 2 to 8, 2026. */
export const periodLabel = (date: CalendarDate, view: CalendarView) => {
  if (view === 'month')
    return new DateFormatter('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
      date.toDate('UTC'),
    );

  const { start } = calendarRange(date, view);
  const last = start.add({ days: 6 });
  const from = start.toDate('UTC');
  const to = last.toDate('UTC');

  if (start.year !== last.year) return `${FULL_DAY.format(from)} to ${FULL_DAY.format(to)}`;

  if (start.month !== last.month)
    return `${MONTH_DAY.format(from)} to ${MONTH_DAY.format(to)}, ${last.year}`;

  return `${MONTH_DAY.format(from)} to ${last.day}, ${last.year}`;
};
