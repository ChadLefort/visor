import * as z from 'zod/mini';

import { DEFAULT_REMINDER, REMINDER_LABELS, REMINDER_MINUTES } from '../calendar/calendar';
import type { Reminder } from '../calendar/calendar';
import { calendarKey } from '../calendar/calendar-sources';
import type { CalendarSources } from '../calendar/calendar-sources';
import { sidebarLayout, viewOn } from '../navigation/views';
import type { ViewId } from '../navigation/views';
import type { Todo } from '../todos/todo-list';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const GRACE = 5 * MINUTE;
// A todo notifies only when it comes due, not when it's made or found already overdue.
const DUE_NOTICE = 10 * MINUTE;

export const CalendarNeedTargetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('event'),
    source: z.enum(['pi', 'home-assistant', 'google']),
    id: z.string(),
    day: z.string(),
    calendar: z.optional(z.object({ key: z.string(), name: z.string() })),
  }),
  z.object({ kind: z.literal('todo'), id: z.string() }),
]);

export type CalendarNeedTarget = z.infer<typeof CalendarNeedTargetSchema>;

export type CalendarNeed = {
  id: string;
  kind: 'event' | 'todo';
  state: 'upcoming' | 'due';
  label: string;
  title: string;
  action: string;
  reason: string;
  detail: string;
  target: CalendarNeedTarget;
  at: string;
  notify: boolean;
  overdue?: true;
};

export type CalendarNeedsInput = {
  sources?: Pick<CalendarSources, 'events' | 'home' | 'google' | 'reminder'>;
  todos?: Todo[];
  now: number;
  timeZone: string;
  off?: readonly ViewId[];
};

export const isTimely = ({ kind }: { kind: string }) => kind === 'event' || kind === 'todo';

type CalendarParts = {
  upcoming?: CalendarNeedsInput['sources'];
  todos?: Todo[];
  sidebar?: Parameters<typeof sidebarLayout>[0];
};

export const calendarInput = (
  { upcoming, todos, sidebar }: CalendarParts,
  { now, timeZone }: { now: number; timeZone: string },
): CalendarNeedsInput => ({
  sources: upcoming,
  todos,
  now,
  timeZone,
  off: sidebarLayout(sidebar).off,
});

const switchedOn = ({ sources, todos, off, ...rest }: CalendarNeedsInput) => ({
  ...rest,
  sources: viewOn('calendar', off) ? sources : undefined,
  todos: viewOn('todos', off) ? todos : undefined,
});

type Occurrence = {
  id: string;
  source: 'pi' | 'home-assistant' | 'google';
  title: string;
  calendar: string;
  key?: string;
  time: { kind: 'timed'; start: string; end: string } | { kind: 'all-day'; startDate: string };
  location?: string;
  notes?: string;
  reminder?: Reminder;
};

const occurrences = (sources: CalendarNeedsInput['sources']): Occurrence[] => {
  const all: Occurrence[] = [
    ...(sources?.events ?? []).map((event) => ({
      id: event.id,
      source: 'pi' as const,
      title: event.title,
      calendar: 'Visor calendar',
      time: event.time,
      location: event.location,
      notes: event.body,
      reminder: event.reminder,
    })),
    ...(sources?.home ?? []).map((event) => ({
      id: event.id,
      source: 'home-assistant' as const,
      title: event.title,
      calendar: event.calendar.name,
      key: calendarKey('home-assistant', event.calendar.id),
      time: event.time,
      location: event.location,
      notes: event.description,
      reminder: event.reminder,
    })),
    ...(sources?.google ?? []).map((event) => ({
      id: event.id,
      source: 'google' as const,
      title: event.title,
      calendar: event.calendar.name,
      key: calendarKey('google', event.calendar.id),
      time: event.time,
      location: event.location,
      notes: event.description,
      reminder: event.reminder,
    })),
  ];

  const seen = new Set<string>();

  return all.filter((item) => {
    const key = `${item.source}:${item.id}`;

    if (seen.has(key)) return false;

    seen.add(key);

    return true;
  });
};

const FORMATS = {
  day: ['en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }],
  clock: ['en-US', { hour: 'numeric', minute: '2-digit' }],
  shortDay: ['en-US', { month: 'short', day: 'numeric' }],
  offset: ['en-US', { timeZoneName: 'longOffset' }],
} satisfies Record<string, [string, Intl.DateTimeFormatOptions]>;

// Making a formatter costs far more than formatting with one, so each is made once per zone.
const formatters = new Map<string, Intl.DateTimeFormat>();

const formatter = (kind: keyof typeof FORMATS, timeZone: string) => {
  const key = `${kind} ${timeZone}`;
  const [locale, options] = FORMATS[kind];
  const format = formatters.get(key) ?? new Intl.DateTimeFormat(locale, { ...options, timeZone });

  formatters.set(key, format);

  return format;
};

export const dayOf = (at: number, timeZone: string) => formatter('day', timeZone).format(at);

const clock = (at: number, timeZone: string) => formatter('clock', timeZone).format(at);

const shortDay = (at: number, timeZone: string) => formatter('shortDay', timeZone).format(at);

const duration = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);

  return minutes % 60 ? `${hours} hr ${minutes % 60} min` : `${hours} hr`;
};

const offsetAt = (at: number, timeZone: string) => {
  const name = formatter('offset', timeZone)
    .formatToParts(at)
    .find((part) => part.type === 'timeZoneName')?.value;

  const [, sign, hours, minutes] = /^GMT([+-])(\d\d):(\d\d)$/.exec(name ?? '') ?? [];

  return sign ? (sign === '-' ? -1 : 1) * (Number(hours) * 60 + Number(minutes)) * MINUTE : 0;
};

// Midnight starting a YYYY-MM-DD date, or a later one, in the zone. Kept off
// @internationalized/date, which would bring React Aria's date chunk into every page's first load.
export const dayStart = (date: string, timeZone: string, days = 0) => {
  const midnight = Date.parse(`${date}T00:00:00Z`) + days * DAY;

  return midnight - offsetAt(midnight - offsetAt(midnight, timeZone), timeZone);
};

type Window = { from: number; until: number; notify: boolean };

const reminderWindow = (
  { time, reminder }: Occurrence,
  fallback: Reminder,
  timeZone: string,
  parsedStart?: number,
): Window | undefined => {
  if (time.kind === 'all-day') {
    const from = parsedStart ?? dayStart(time.startDate, timeZone);
    const until = dayStart(time.startDate, timeZone, 1);

    if (!reminder) return { from, until, notify: false };

    const lead = REMINDER_MINUTES[reminder];

    return lead === undefined ? undefined : { from: from - lead * MINUTE, until, notify: true };
  }

  const lead = REMINDER_MINUTES[reminder ?? fallback];
  const start = parsedStart ?? Date.parse(time.start);

  return lead === undefined
    ? undefined
    : { from: start - lead * MINUTE, until: start + GRACE, notify: true };
};

const compareAscii = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const eventWording = (event: Occurrence, start: number, minutes: number, timeZone: string) => {
  const { time, calendar } = event;
  const soon = minutes > 0 ? `In ${duration(minutes)}` : undefined;

  if (time.kind === 'all-day') {
    return {
      at: time.startDate,
      label: 'All day',
      action: soon ?? 'Today',
      reason: calendar,
      detail: `${shortDay(start, timeZone)}, all day · ${calendar}`,
    };
  }

  const startsAt = clock(start, timeZone);
  const until = clock(Date.parse(time.end), timeZone);

  return {
    at: time.start,
    label: startsAt,
    action: soon ?? 'Now',
    reason: `${calendar} · until ${until}`,
    detail: `${startsAt} to ${until} · ${calendar}`,
  };
};

const eventNeed = (
  event: Occurrence,
  fallback: Reminder,
  now: number,
  timeZone: string,
): CalendarNeed[] => {
  const { time } = event;
  const start = time.kind === 'timed' ? Date.parse(time.start) : dayStart(time.startDate, timeZone);
  const window = reminderWindow(event, fallback, timeZone, start);

  if (!window || now < window.from || now >= window.until) return [];

  const day = time.kind === 'timed' ? dayOf(start, timeZone) : time.startDate;
  const lead = event.reminder ?? (time.kind === 'timed' ? fallback : undefined);

  const { at, detail, ...wording } = eventWording(
    event,
    start,
    Math.ceil((start - now) / MINUTE),
    timeZone,
  );

  return [
    {
      ...wording,
      id: `event:${event.source}:${event.id}:${at}`,
      kind: 'event',
      state: 'upcoming',
      title: event.title,
      detail: lead ? `${detail} · Reminder ${REMINDER_LABELS[lead].toLowerCase()}` : detail,
      target: {
        kind: 'event',
        source: event.source,
        id: event.id,
        day,
        ...(event.key ? { calendar: { key: event.key, name: event.calendar } } : {}),
      },
      at,
      notify: window.notify,
    },
  ];
};

const todoNeed = (todo: Todo, now: number, todayDay: string, timeZone: string): CalendarNeed[] => {
  const due = todo.dueAt ? Date.parse(todo.dueAt) : Number.NaN;

  if (!todo.dueAt || todo.completedAt || !(due <= now)) return [];

  const today = dayOf(due, timeZone) === todayDay;
  const dueClock = clock(due, timeZone);
  const dueDay = today ? '' : shortDay(due, timeZone);
  const when = today ? dueClock : `${dueDay}, ${dueClock}`;

  return [
    {
      id: `todo:${todo.id}:${todo.dueAt}`,
      kind: 'todo',
      state: 'due',
      label: today ? dueClock : dueDay,
      title: todo.title,
      action: today ? 'Due' : 'Overdue',
      reason: `Todo due ${when}`,
      detail: `Todo due ${when}`,
      target: { kind: 'todo', id: todo.id },
      at: new Date(due).toISOString(),
      notify: now - due < DUE_NOTICE,
      ...(today ? {} : { overdue: true as const }),
    },
  ];
};

export const calendarNeeds = (input: CalendarNeedsInput) => {
  const { sources, todos, now, timeZone } = switchedOn(input);
  const todayDay = todos?.length ? dayOf(now, timeZone) : '';

  return [
    ...occurrences(sources)
      .flatMap((event) => eventNeed(event, sources?.reminder ?? DEFAULT_REMINDER, now, timeZone))
      .sort((a, b) => compareAscii(a.at, b.at)),
    ...(todos ?? [])
      .flatMap((todo) => todoNeed(todo, now, todayDay, timeZone))
      .sort((a, b) => compareAscii(a.at, b.at)),
  ];
};

export type TodayEvent = {
  id: string;
  title: string;
  label: string;
  start?: number;
  end?: number;
  calendar: string;
  location?: string;
  notes?: string;
  target: Extract<CalendarNeedTarget, { kind: 'event' }>;
};

export const todayEvents = (input: Omit<CalendarNeedsInput, 'todos'>): TodayEvent[] => {
  const { sources, now, timeZone } = switchedOn(input);
  const today = dayOf(now, timeZone);

  const events = occurrences(sources).flatMap(
    ({ id, source, title, key, calendar, time, location, notes }) => {
      const start = time.kind === 'timed' ? Date.parse(time.start) : undefined;
      const day = time.kind === 'timed' ? dayOf(Date.parse(time.start), timeZone) : time.startDate;

      if (day !== today || (time.kind === 'timed' && Date.parse(time.end) <= now)) return [];

      return [
        {
          id: `${source}:${id}`,
          title,
          label: start === undefined ? 'All day' : clock(start, timeZone),
          ...(start === undefined ? {} : { start }),
          ...(time.kind === 'timed' ? { end: Date.parse(time.end) } : {}),
          calendar,
          ...(location ? { location } : {}),
          ...(notes ? { notes } : {}),
          target: {
            kind: 'event' as const,
            source,
            id,
            day: today,
            ...(key ? { calendar: { key, name: calendar } } : {}),
          },
        },
      ];
    },
  );

  return events.sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
};

export const nextCalendarNeed = (input: CalendarNeedsInput) => {
  const { sources, todos, now, timeZone } = switchedOn(input);

  return Math.min(
    ...occurrences(sources).flatMap((event) => {
      const window = reminderWindow(event, sources?.reminder ?? DEFAULT_REMINDER, timeZone);

      return window?.notify && window.from > now ? [window.from] : [];
    }),
    ...(todos ?? []).flatMap((todo) => {
      const due = todo.dueAt ? Date.parse(todo.dueAt) : Number.NaN;

      return !todo.completedAt && due > now ? [due] : [];
    }),
  );
};

/**
 * Synced todos' and Visor events' reminders a linked instance leaves to the leader, which alone
 * fires them. `away` says the leader isn't answering, so what's held now waits here.
 */
export type HeldReminders = { todos: boolean; events: boolean; away: boolean };

export type ReminderSwitches = {
  events: boolean;
  todos: boolean;
  homeAssistant: boolean;
  held?: HeldReminders;
};

const switchedTo = (need: CalendarNeed, switches?: ReminderSwitches) => {
  if (!switches) return true;

  if (need.target.kind === 'todo') return switches.todos;

  return switches.events && (need.target.source === 'pi' || switches.homeAssistant);
};

const isHeld = (need: CalendarNeed, held?: HeldReminders) =>
  Boolean(
    held && (need.target.kind === 'todo' ? held.todos : held.events && need.target.source === 'pi'),
  );

export const heldNow = (input: CalendarNeedsInput, switches?: ReminderSwitches) =>
  calendarNeeds(input).filter(
    (need) => need.notify && switchedTo(need, switches) && isHeld(need, switches?.held),
  );

/**
 * The needs to notify about now, for one place that sends reminders over time: those that notify,
 * as the owner's switches allow (all, without switches), less those held for the leader. One held
 * while the leader is away waits past its usual moment until this instance no longer holds it, as
 * when it's made lead, then notifies late for as long as it's still in Needs you: a todo until
 * it's completed, an event until five minutes after it starts. One a leader answers for again is
 * that leader's, so it stops waiting here.
 */
export const createReminderQueue = () => {
  const waiting = new Set<string>();

  return (input: CalendarNeedsInput, switches?: ReminderSwitches) => {
    const needs = calendarNeeds(input).filter((need) => switchedTo(need, switches));
    const current = new Set(needs.map((need) => need.id));

    for (const id of waiting) if (!current.has(id)) waiting.delete(id);

    return needs.filter((need) => {
      if (!isHeld(need, switches?.held)) return need.notify || waiting.has(need.id);

      if (!switches?.held?.away) waiting.delete(need.id);
      else if (need.notify) waiting.add(need.id);

      return false;
    });
  };
};

export const calendarNeedPath = (target: CalendarNeedTarget) => {
  if (target.kind === 'todo') return `/todos?todo=${encodeURIComponent(target.id)}`;

  const selected = { pi: 'event', 'home-assistant': 'home', google: 'google' }[target.source];

  return `/calendar?date=${target.day}&${selected}=${encodeURIComponent(target.id)}`;
};
