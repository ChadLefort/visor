import {
  DateFormatter,
  parseAbsolute,
  parseDate,
  parseDateTime,
  toCalendarDateTime,
  toZoned,
} from '@internationalized/date';
import {
  type CalendarEvent,
  type CalendarEventInput,
  CalendarEventInputSchema,
  CalendarLinksSchema,
  type Reminder,
} from '@visor/shared/calendar';
import type { GoogleEventInput } from '@visor/shared/calendar-sources';
import { linkedTodo, type Todo, todoSeries } from '@visor/shared/todo-list';

import { tryParse } from '@/web/shared/try-parse';

export type EventDraft = {
  title: string;
  body: string;
  location: string;
  allDay: boolean;
  start: string;
  end: string;
  timeZone: string;
  todoIds: string[];
  conversationKeys: string[];
  urls: string;
  /** Unset takes the default. */
  reminder?: Reminder;
  /** Where a new event goes: `pi`, or a writable Google calendar's key. */
  calendar: string;
};

export const eventDraft = (
  date: string,
  timeZone: string,
  event?: CalendarEvent,
  calendar = 'pi',
): EventDraft => {
  const time = event?.time;
  const zone = time?.kind === 'timed' ? time.timeZone : timeZone;

  return {
    title: event?.title ?? '',
    body: event?.body ?? '',
    location: event?.location ?? '',
    allDay: time?.kind === 'all-day',
    start:
      time?.kind === 'all-day'
        ? time.startDate
        : time?.kind === 'timed'
          ? toCalendarDateTime(parseAbsolute(time.start, zone)).toString().slice(0, 16)
          : `${date}T09:00`,
    end:
      time?.kind === 'all-day'
        ? parseDate(time.endDate).subtract({ days: 1 }).toString()
        : time?.kind === 'timed'
          ? toCalendarDateTime(parseAbsolute(time.end, zone)).toString().slice(0, 16)
          : `${date}T10:00`,
    timeZone: zone,
    todoIds: event?.links?.todoIds ?? [],
    conversationKeys: event?.links?.conversationKeys ?? [],
    urls: event?.links?.urls?.join('\n') ?? '',
    reminder: event?.reminder,
    calendar: event ? 'pi' : calendar,
  };
};

export const eventInput = (draft: EventDraft): CalendarEventInput | undefined =>
  tryParse(() => {
    const time = draft.allDay
      ? {
          kind: 'all-day' as const,
          startDate: draft.start,
          endDate: parseDate(draft.end).add({ days: 1 }).toString(),
        }
      : {
          kind: 'timed' as const,
          start: toZoned(parseDateTime(draft.start), draft.timeZone, 'reject')
            .toDate()
            .toISOString(),
          end: toZoned(parseDateTime(draft.end), draft.timeZone, 'reject').toDate().toISOString(),
          timeZone: draft.timeZone,
        };

    const parsed = CalendarEventInputSchema.safeParse({
      title: draft.title,
      body: draft.body,
      location: draft.location || undefined,
      time,
      links: {
        todoIds: draft.todoIds,
        conversationKeys: draft.conversationKeys,
        urls: draft.urls
          .split('\n')
          .map((url) => url.trim())
          .filter(Boolean),
      },
      reminder: draft.reminder,
    });

    return parsed.success ? parsed.data : undefined;
  });

export const changeAllDay = (draft: EventDraft, allDay: boolean): EventDraft => ({
  ...draft,
  allDay,
  start: allDay ? draft.start.slice(0, 10) : `${draft.start}T09:00`,
  end: allDay ? draft.end.slice(0, 10) : `${draft.end}T10:00`,
});

const instant = (value: string, timeZone: string) =>
  toZoned(parseDateTime(value), timeZone, 'reject').toDate().getTime();

/** A new start keeps the event's length, so moving an event doesn't leave its end behind. */
export const moveStart = (draft: EventDraft, start: string): EventDraft =>
  tryParse(() => {
    if (draft.allDay) {
      const days = Math.max(parseDate(draft.end).compare(parseDate(draft.start)), 0);

      return { ...draft, start, end: parseDate(start).add({ days }).toString() };
    }

    const minutes = (instant(draft.end, 'UTC') - instant(draft.start, 'UTC')) / 60_000;

    return {
      ...draft,
      start,
      end: parseDateTime(start)
        .add({ minutes: Math.max(minutes, 0) })
        .toString()
        .slice(0, 16),
    };
  }) ?? { ...draft, start };

const endProblem = (draft: EventDraft) => {
  if (!draft.start || !draft.end) return undefined;

  const before = tryParse(() =>
    draft.allDay
      ? parseDate(draft.end).compare(parseDate(draft.start)) < 0
      : instant(draft.end, draft.timeZone) <= instant(draft.start, draft.timeZone),
  );

  if (before === undefined)
    return draft.allDay ? undefined : 'Choose a time that exists in this time zone.';

  return before ? 'Ends before it starts.' : undefined;
};

const urlProblem = (draft: EventDraft) => {
  const urls = draft.urls
    .split('\n')
    .map((url) => url.trim())
    .filter(Boolean);

  return CalendarLinksSchema.shape.urls.safeParse(urls).success
    ? undefined
    : 'Use distinct http or https links, one per line.';
};

/** What's wrong with a field, shown beside it, rather than why the whole draft can't save. */
export const eventProblems = (draft: EventDraft) => ({
  end: endProblem(draft),
  urls: urlProblem(draft),
});

// Wall-clock parts as typed, so formatting in UTC shows them unchanged.
const DAY = new DateFormatter('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const TIME = new DateFormatter('en-US', { timeStyle: 'short', timeZone: 'UTC' });

/** "Nov 7 · 2:00 to 3:00 PM", or "Nov 9 · All day". */
export const whenLabel = (draft: Pick<EventDraft, 'allDay' | 'start' | 'end'>) =>
  tryParse(() => {
    if (draft.allDay) {
      const [start, end] = [parseDate(draft.start), parseDate(draft.end)];

      const days =
        start.compare(end) === 0
          ? DAY.format(start.toDate('UTC'))
          : `${DAY.format(start.toDate('UTC'))} to ${DAY.format(end.toDate('UTC'))}`;

      return `${days} · All day`;
    }

    const [start, end] = [
      parseDateTime(draft.start).toDate('UTC'),
      parseDateTime(draft.end).toDate('UTC'),
    ];

    return DAY.format(start) === DAY.format(end)
      ? `${DAY.format(start)} · ${TIME.format(start)} to ${TIME.format(end)}`
      : `${DAY.format(start)}, ${TIME.format(start)} to ${DAY.format(end)}, ${TIME.format(end)}`;
  });

const GOOGLE_KEY = 'google:';

/** A new event for a Google calendar instead, which keeps no links; its reminder stays in Visor. */
export const googleInput = (draft: EventDraft): GoogleEventInput | undefined => {
  const input = draft.calendar.startsWith(GOOGLE_KEY) ? eventInput(draft) : undefined;

  if (!input) return undefined;

  const { links: _links, ...fields } = input;

  return { ...fields, calendar: draft.calendar.slice(GOOGLE_KEY.length) };
};

export type TodoChoice = Pick<Todo, 'id' | 'title' | 'series' | 'completedAt'>;

/**
 * The to-dos an event can still link: one per series, its open occurrence, leaving out a series
 * already linked through any of its occurrences.
 */
export const linkableTodos = (todos: readonly TodoChoice[], linkedIds: readonly string[]) => {
  const linked = new Set(
    linkedIds.map((id) => {
      const todo = todos.find((item) => item.id === id);

      return todo ? todoSeries(todo) : id;
    }),
  );

  return [...new Set(todos.map(todoSeries))]
    .filter((series) => !linked.has(series))
    .flatMap((series) => {
      const todo = linkedTodo(todos, series);

      return todo && !todo.completedAt ? [todo] : [];
    });
};
