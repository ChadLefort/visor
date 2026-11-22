// Calendar events about to start and todos that came due, for Needs you and the notifications
// Visor sends at the same moment.
import * as z from 'zod/mini';

import { DEFAULT_REMINDER, type Reminder, REMINDER_LABELS, REMINDER_MINUTES } from './calendar';
import { calendarKey, type CalendarSources } from './calendar-sources';
import type { Todo } from './todo-list';
import { sidebarLayout, type ViewId, viewOn } from './views';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// A meeting that just started still shows for a few minutes, then leaves.
const GRACE = 5 * MINUTE;
// A todo notifies only when it comes due, not when it's made or found already overdue.
const DUE_NOTICE = 10 * MINUTE;

export const CalendarNeedTargetSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('event'),
    source: z.enum(['pi', 'home-assistant', 'google']),
    id: z.string(),
    day: z.string(),
    /** A Home Assistant or Google event's calendar, for its color and icon. */
    calendar: z.optional(z.object({ key: z.string(), name: z.string() })),
  }),
  z.object({ kind: z.literal('todo'), id: z.string() }),
]);

export type CalendarNeedTarget = z.infer<typeof CalendarNeedTargetSchema>;

export type CalendarNeed = {
  /** Names the event or todo and its time, so a moved one is a new need. */
  id: string;
  kind: 'event' | 'todo';
  state: 'upcoming' | 'due';
  /** The time, like 10:30 AM, or All day. */
  label: string;
  title: string;
  /** Like In 10 min, Now, Today or Due. */
  action: string;
  reason: string;
  /** Everything about it in one line, like its time, calendar and reminder, for a tooltip. */
  detail: string;
  target: CalendarNeedTarget;
  /** The event's start, or its date when all-day, or the todo's due time. */
  at: string;
  /** Whether Visor sends a notification for it; all-day events without a reminder only show. */
  notify: boolean;
  /** A todo due on an earlier day. */
  overdue?: true;
};

export type CalendarNeedsInput = {
  /** Every calendar's events, with the owner's default reminder for those without one. */
  sources?: Pick<CalendarSources, 'events' | 'home' | 'google' | 'reminder'>;
  todos?: Todo[];
  now: number;
  timeZone: string;
  /** Views turned off in Settings, Sidebar; Calendar or Todos off takes its rows and reminders. */
  off?: readonly ViewId[];
};

/** Whether a row is about an event or a todo, which come and go with the clock and lead Needs you. */
export const isTimely = ({ kind }: { kind: string }) => kind === 'event' || kind === 'todo';

type CalendarParts = {
  upcoming?: CalendarNeedsInput['sources'];
  todos?: Todo[];
  sidebar?: Parameters<typeof sidebarLayout>[0];
};

/** What starting events and due todos are read from: the dashboard's parts, in the owner's time zone. */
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
  /** Another calendar's key, like `google:team@…`. */
  key?: string;
  time: { kind: 'timed'; start: string; end: string } | { kind: 'all-day'; startDate: string };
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
      reminder: event.reminder,
    })),
    ...(sources?.home ?? []).map((event) => ({
      id: event.id,
      source: 'home-assistant' as const,
      title: event.title,
      calendar: event.calendar.name,
      key: calendarKey('home-assistant', event.calendar.id),
      time: event.time,
      reminder: event.reminder,
    })),
    ...(sources?.google ?? []).map((event) => ({
      id: event.id,
      source: 'google' as const,
      title: event.title,
      calendar: event.calendar.name,
      key: calendarKey('google', event.calendar.id),
      time: event.time,
      reminder: event.reminder,
    })),
  ];

  return all.filter(
    (item, index) =>
      all.findIndex((other) => other.source === item.source && other.id === item.id) === index,
  );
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

/** The YYYY-MM-DD date of a moment in the zone. */
export const dayOf = (at: number, timeZone: string) => formatter('day', timeZone).format(at);

const clock = (at: number, timeZone: string) => formatter('clock', timeZone).format(at);

const shortDay = (at: number, timeZone: string) => formatter('shortDay', timeZone).format(at);

// Like 10 min, 2 hr or 1 hr 30 min.
const duration = (minutes: number) => {
  if (minutes < 60) return `${minutes} min`;

  const hours = Math.floor(minutes / 60);

  return minutes % 60 ? `${hours} hr ${minutes % 60} min` : `${hours} hr`;
};

// The zone's offset from UTC at a moment, from its name like GMT-05:00.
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

/**
 * When an event is in Needs you: from its reminder before the start until just after it, or for an
 * all-day event without its own reminder, the whole first day with no notice. None is never.
 */
const reminderWindow = (
  { time, reminder }: Occurrence,
  fallback: Reminder,
  timeZone: string,
): Window | undefined => {
  if (time.kind === 'all-day') {
    const from = dayStart(time.startDate, timeZone);
    const until = dayStart(time.startDate, timeZone, 1);

    if (!reminder) return { from, until, notify: false };

    const lead = REMINDER_MINUTES[reminder];

    return lead === undefined ? undefined : { from: from - lead * MINUTE, until, notify: true };
  }

  const lead = REMINDER_MINUTES[reminder ?? fallback];
  const start = Date.parse(time.start);

  return lead === undefined
    ? undefined
    : { from: start - lead * MINUTE, until: start + GRACE, notify: true };
};

// What an event's row says, timed or all day, once it's within its window.
const eventWording = (event: Occurrence, start: number, minutes: number, timeZone: string) => {
  const { time, calendar } = event;
  const soon = minutes > 0 ? `In ${duration(minutes)}` : undefined;

  if (time.kind === 'all-day')
    return {
      at: time.startDate,
      label: 'All day',
      action: soon ?? 'Today',
      reason: calendar,
      detail: `${shortDay(start, timeZone)}, all day · ${calendar}`,
    };

  const until = clock(Date.parse(time.end), timeZone);

  return {
    at: time.start,
    label: clock(start, timeZone),
    action: soon ?? 'Now',
    reason: `${calendar} · until ${until}`,
    detail: `${clock(start, timeZone)} to ${until} · ${calendar}`,
  };
};

const eventNeed = (
  event: Occurrence,
  fallback: Reminder,
  now: number,
  timeZone: string,
): CalendarNeed[] => {
  const { time } = event;
  const window = reminderWindow(event, fallback, timeZone);

  if (!window || now < window.from || now >= window.until) return [];

  const start = time.kind === 'timed' ? Date.parse(time.start) : dayStart(time.startDate, timeZone);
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

const todoNeed = (todo: Todo, now: number, timeZone: string): CalendarNeed[] => {
  const due = todo.dueAt ? Date.parse(todo.dueAt) : Number.NaN;

  if (!todo.dueAt || todo.completedAt || !(due <= now)) return [];

  const today = dayOf(due, timeZone) === dayOf(now, timeZone);
  const when = today ? clock(due, timeZone) : `${shortDay(due, timeZone)}, ${clock(due, timeZone)}`;

  return [
    {
      id: `todo:${todo.id}:${todo.dueAt}`,
      kind: 'todo',
      state: 'due',
      label: today ? clock(due, timeZone) : shortDay(due, timeZone),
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

/** Events within their reminder, today's all-day events and due todos, soonest first. */
export const calendarNeeds = (input: CalendarNeedsInput) => {
  const { sources, todos, now, timeZone } = switchedOn(input);

  return [
    ...occurrences(sources)
      .flatMap((event) => eventNeed(event, sources?.reminder ?? DEFAULT_REMINDER, now, timeZone))
      .sort((a, b) => a.at.localeCompare(b.at)),
    ...(todos ?? [])
      .flatMap((todo) => todoNeed(todo, now, timeZone))
      .sort((a, b) => a.at.localeCompare(b.at)),
  ];
};

export type TodayEvent = {
  id: string;
  title: string;
  /** The start, like 3:30 PM, or All day. */
  label: string;
  /** When a timed event starts; all-day ones have none. */
  start?: number;
  target: CalendarNeedTarget;
};

/** Today's all-day events, then its timed events that haven't ended, soonest first. */
export const todayEvents = (input: Omit<CalendarNeedsInput, 'todos'>): TodayEvent[] => {
  const { sources, now, timeZone } = switchedOn(input);
  const today = dayOf(now, timeZone);

  const events = occurrences(sources).flatMap(({ id, source, title, key, calendar, time }) => {
    const start = time.kind === 'timed' ? Date.parse(time.start) : undefined;
    const day = time.kind === 'timed' ? dayOf(Date.parse(time.start), timeZone) : time.startDate;

    if (day !== today || (time.kind === 'timed' && Date.parse(time.end) <= now)) return [];

    return [
      {
        id: `${source}:${id}`,
        title,
        label: start === undefined ? 'All day' : clock(start, timeZone),
        ...(start === undefined ? {} : { start }),
        target: {
          kind: 'event' as const,
          source,
          id,
          day: today,
          ...(key ? { calendar: { key, name: calendar } } : {}),
        },
      },
    ];
  });

  return events.sort((a, b) => (a.start ?? 0) - (b.start ?? 0));
};

/** When the next event's reminder or todo comes into Needs you with a notification, or Infinity. */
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

/** The owner's reminder switches, and what this instance holds for the leader. */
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

/** Where a need opens: the event on its day in Calendar, or the todo in Todos. */
export const calendarNeedPath = (target: CalendarNeedTarget) => {
  if (target.kind === 'todo') return `/todos?todo=${encodeURIComponent(target.id)}`;

  const selected = { pi: 'event', 'home-assistant': 'home', google: 'google' }[target.source];

  return `/calendar?date=${target.day}&${selected}=${encodeURIComponent(target.id)}`;
};

/** Whether a path is one a reminder opens, so a notification can't be pointed anywhere else. */
export const isReminderPath = (path: string) => /^\/(calendar|todos)\?[^#\s]*$/.test(path);
