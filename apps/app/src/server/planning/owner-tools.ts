import type { Context } from '@earendil-works/chord/context';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { Schema } from '@earendil-works/pi-schema';
import { parseAbsolute, parseDate, today } from '@internationalized/date';
import type { CalendarDate } from '@internationalized/date';
import {
  CalendarDateSchema,
  CalendarEventInputSchema,
  CalendarEventSchema,
  CalendarRangeSchema,
  MAX_CALENDAR_RANGE_DAYS,
} from '@visor/shared/calendar/calendar';
import type { CalendarEvent, CalendarEventInput } from '@visor/shared/calendar/calendar';
import type { CalendarSources } from '@visor/shared/calendar/calendar-sources';
import { describeSchedule } from '@visor/shared/crons/cron-schedule';
import { TimeZoneSchema } from '@visor/shared/crons/crons';
import { objectKeys } from '@visor/shared/object-keys';
import { localTimeZone } from '@visor/shared/time/time-zone';
import { TODO_FIELDS, TODO_ID, TODO_PAGE, TodoInputSchema } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';
import { TOOL_CATALOG, toolRegistration } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { createCalendarActions } from '~/server/calendar/actions';
import type { CalendarActions } from '~/server/calendar/actions';
import { followMovedEvents } from '~/server/calendar/runtime';
import type { CalendarSourcesReader } from '~/server/calendar/sources';
import { personalSection, requirePersonal } from '~/server/chats/capabilities';
import { clip } from '~/server/chats/text';
import type { CronActions } from '~/server/crons/actions';
import { howToReach, LOADED, offersCodemode } from '~/server/runtime/codemode-guidance';
import type { FeatureContext } from '~/server/runtime/feature-context';
import { sandboxedConversation } from '~/server/sandbox/tools';
import { createTodoActions } from '~/server/todos/actions';
import type { TodoActions } from '~/server/todos/actions';
import { parseTodoEdit } from '~/server/todos/documents';
import { refuseExtraFields, requireField } from '~/server/tools/action-fields';
import { textOutput } from '~/server/tools/text-output';
import { ItemDoc } from '~/server/workflow/documents';

const WHAT = 'Todo and calendar tools';

type CalendarTime = CalendarEventInput['time'];

const requireOwnChat = async (api: ToolExecutionApi, context: Context) => {
  await requirePersonal(api, api.conversationId, WHAT, context);

  if (await sandboxedConversation(api, context)) {
    throw new Error("A sandboxed chat can't reach the owner's todos or calendar.");
  }
};

export type OwnerPlanning = {
  todos: Pick<
    TodoActions,
    | 'listTodos'
    | 'listDoneTodos'
    | 'findTodos'
    | 'createTodo'
    | 'editTodo'
    | 'completeTodo'
    | 'reopenTodo'
    | 'deleteTodo'
  >;
  events: Pick<
    CalendarActions,
    'createCalendarEvent' | 'getCalendarEvent' | 'editCalendarEvent' | 'deleteCalendarEvent'
  >;
  calendars: Pick<CalendarSourcesReader, 'read'>;
  now: () => number;
};

export const ownerPlanning = (
  late: FeatureContext,
  { owner, now = Date.now }: { owner?: OwnerPrincipal; now?: () => number },
  crons: CronActions,
  calendars: OwnerPlanning['calendars'],
): OwnerPlanning => ({
  todos: createTodoActions({ ...late, owner, now }),
  events: createCalendarActions({ ...late, owner, now, onMoved: followMovedEvents(crons) }),
  calendars,
  now,
});

const inZone = (at: string, zone: string) =>
  parseAbsolute(at, zone).toString().replace(/\[.*$/, '');

const weekday = (at: Date, zone: string) =>
  at.toLocaleDateString('en-US', { weekday: 'short', timeZone: zone });

const instantText = (at: string, zone: string) =>
  `${weekday(new Date(at), zone)} ${inZone(at, zone)}`;

const dayText = (day: string) => `${weekday(new Date(day), 'UTC')} ${day}`;

const NOTES_SHOWN = 300;

const notesLine = (written: string, whole = false) => {
  const cut = !whole && written.length > NOTES_SHOWN;
  const shown = cut ? `${clip(written, NOTES_SHOWN)} (cut, list this id for all of it)` : written;

  return `  notes: ${shown.replaceAll('\n', '\n    ')}`;
};

const todoLine = (todo: Todo, whole = false) => {
  const zone = todo.timeZone ?? localTimeZone();

  return [
    `${todo.id}: ${todo.title}${todo.completedAt ? ` (done ${instantText(todo.completedAt, zone)})` : ''}`,
    ...(todo.dueAt ? [`  due ${instantText(todo.dueAt, zone)}, ${zone}`] : []),
    ...(todo.repeat ? [`  repeats: ${describeSchedule(todo.repeat)}`] : []),
    ...(todo.notes ? [notesLine(todo.notes, whole)] : []),
  ].join('\n');
};

type EventTime = CalendarTime | CalendarSources['home'][number]['time'];

const timeText = (time: EventTime, listed: string) => {
  if (time.kind === 'all-day') {
    return `all day from ${dayText(time.startDate)} until ${dayText(time.endDate)} (exclusive)`;
  }

  const zone = 'timeZone' in time ? time.timeZone : listed;

  return `${instantText(time.start, zone)} to ${inZone(time.end, zone)}, ${zone}`;
};

type ShownEvent = { title: string; time: EventTime; location?: string };

const eventLine = (from: string, { title: said, time, location }: ShownEvent, zone: string) =>
  `${said}: ${timeText(time, zone)}${location ? `, at ${location}` : ''} (${from})`;

const visorEvent = (event: CalendarEvent, zone = localTimeZone(), whole = false) =>
  [
    eventLine(`Visor, ${event.id}`, event, zone),
    ...(event.body ? [notesLine(event.body, whole)] : []),
  ].join('\n');

const matching = (query = '') => {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);

  return ({ title: said, location = '' }: ShownEvent, written = '') => {
    const text = `${said} ${location} ${written}`.toLowerCase();

    return !words.length || words.some((word) => text.includes(word));
  };
};

const eventLines = (sources: CalendarSources, zone: string, query?: string) => {
  const fits = matching(query);

  return [
    ...sources.events
      .filter((event) => fits(event, event.body))
      .map((event) => ({ at: event.time, line: visorEvent(event, zone) })),
    ...sources.home
      .filter((event) => fits(event))
      .map((event) => ({
        at: event.time,
        line: eventLine(`${event.calendar.name}, Home Assistant`, event, zone),
      })),
    ...(sources.google ?? [])
      .filter((event) => fits(event))
      .map((event) => ({
        at: event.time,
        line: eventLine(`${event.calendar.name}, Google`, event, zone),
      })),
  ]
    .toSorted((a, b) => startOf(a.at).localeCompare(startOf(b.at)))
    .map(({ line }) => line);
};

const startOf = (time: EventTime) => (time.kind === 'timed' ? time.start : time.startDate);

const { title, notes, dueAt, timeZone } = TodoInputSchema.shape;

const MOST_MINUTES = 7 * 24 * 60;

const ZONE =
  "An IANA zone, like America/Chicago. Left out, this machine's, or in an edit the one it has.";

const TodosSchema = z.strictObject({
  action: z.enum(objectKeys(TOOL_CATALOG.todos.actions)),
  title: z.optional(title),
  notes: z.optional(notes),
  dueAt: z.optional(
    z
      .nullable(dueAt)
      .check(
        z.describe(
          'When it is due, with its UTC offset, like 2026-11-13T17:00:00-06:00. The owner is notified then. In an edit, null takes the time off.',
        ),
      ),
  ),
  dueInMinutes: z.optional(
    z
      .int()
      .check(
        z.gte(1),
        z.lte(MOST_MINUTES),
        z.describe(
          'Due this many minutes from now, instead of `dueAt`, like 20 for "in 20 minutes".',
        ),
      ),
  ),
  timeZone: z.optional(timeZone.check(z.describe(ZONE))),
  id: z.optional(z.string().check(z.regex(TODO_ID))),
  done: z.optional(
    z.boolean().check(z.describe('Lists the finished todos instead of the open ones.')),
  ),
});

type TodosArgs = z.infer<typeof TodosSchema>;

const TODO_ARGS: Record<TodosArgs['action'], ReadonlySet<string>> = {
  list: new Set(['done', 'id']),
  add: new Set(['title', 'notes', 'dueAt', 'dueInMinutes', 'timeZone']),
  edit: new Set(['id', 'title', 'notes', 'dueAt', 'dueInMinutes', 'timeZone']),
  complete: new Set(['id']),
  reopen: new Set(['id']),
  delete: new Set(['id']),
};

const OffsetInstant = z.iso
  .datetime({ offset: true })
  .check(z.describe('With its UTC offset, like 2026-11-17T15:00:00-06:00.'));

const EventTimeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('timed'),
    start: OffsetInstant,
    end: OffsetInstant,
    timeZone: z.optional(TimeZoneSchema.check(z.describe(ZONE))),
  }),
  z.strictObject({
    kind: z.literal('all-day'),
    startDate: CalendarDateSchema,
    endDate: CalendarDateSchema.check(z.describe('The day after the last day.')),
  }),
]);

const LISTED_DAYS = 30;

const { start, end, timeZone: rangeZone } = CalendarRangeSchema.shape;

const CalendarSchema = z.strictObject({
  action: z.enum(objectKeys(TOOL_CATALOG.calendar.actions)),
  from: z.optional(start.check(z.describe('The first day. Left out, today.'))),
  to: z.optional(
    end.check(
      z.describe(
        `The day after the last day, at most ${MAX_CALENDAR_RANGE_DAYS} days after the first. Left out, ${LISTED_DAYS} days after the first, or ${MAX_CALENDAR_RANGE_DAYS} with \`query\`.`,
      ),
    ),
  ),
  timeZone: z.optional(rangeZone.check(z.describe(ZONE))),
  query: z.optional(
    z
      .string()
      .check(
        z.minLength(1),
        z.maxLength(200),
        z.describe('Lists only events with any of these words in the title, place or notes.'),
      ),
  ),
  title: z.optional(CalendarEventInputSchema.shape.title),
  time: z.optional(EventTimeSchema),
  location: z.optional(CalendarEventInputSchema.shape.location),
  notes: z.optional(CalendarEventInputSchema.shape.body),
  id: z.optional(CalendarEventSchema.shape.id),
});

type CalendarArgs = z.infer<typeof CalendarSchema>;

const CALENDAR_FIELDS: Record<CalendarArgs['action'], ReadonlySet<string>> = {
  list: new Set(['from', 'to', 'timeZone', 'id', 'query']),
  add: new Set(['title', 'time', 'timeZone', 'location', 'notes']),
  edit: new Set(['id', 'title', 'time', 'timeZone', 'location', 'notes']),
  delete: new Set(['id']),
};

const storedTime = (time: z.infer<typeof EventTimeSchema>, zone = localTimeZone()): CalendarTime =>
  time.kind === 'timed'
    ? {
        ...time,
        start: new Date(time.start).toISOString(),
        end: new Date(time.end).toISOString(),
        timeZone: time.timeZone ?? zone,
      }
    : time;

// oxlint-disable-next-line visor/comments -- Pi checks a call against `format` itself
// Without Zod's own patterns for these, which are 300 characters each.
const schema = <T extends z.ZodMiniType>(type: T) =>
  z.toJSONSchema(type, {
    override: ({ jsonSchema }) => {
      if (jsonSchema.format === 'date' || jsonSchema.format === 'date-time') {
        delete jsonSchema.pattern;
      }
    },
  }) as Schema<z.infer<T>>;

type TodoAct = (planning: OwnerPlanning, args: TodosArgs, context: Context) => Promise<string>;

const namedTodo = async (planning: OwnerPlanning, args: TodosArgs, context: Context) => {
  const id = requireField(args.id, args.action, 'id');
  const [todo] = (await planning.todos.findTodos([id], undefined, context)).items;

  if (!todo) throw new Error(`There's no todo ${id}. List them with the list action.`);

  return todo;
};

const editOf = (
  todo: Todo,
  { title: said, notes: written, dueAt: due, timeZone: zone }: TodosArgs,
) => {
  const kept = Object.fromEntries(objectKeys(TODO_FIELDS).map((field) => [field, todo[field]]));

  return parseTodoEdit({
    ...kept,
    ...(said === undefined ? {} : { title: said }),
    ...(written === undefined ? {} : { notes: written }),
    ...(zone === undefined ? {} : { timeZone: zone }),
    ...(due ? { dueAt: due, timeZone: zone ?? todo.timeZone ?? localTimeZone() } : {}),
    ...(due === null ? { dueAt: undefined, timeZone: undefined, repeat: undefined } : {}),
    revision: todo.revision,
  });
};

const doneLines = async (planning: OwnerPlanning, context: Context) => {
  const { items, total } = await planning.todos.listDoneTodos(
    { limit: TODO_PAGE },
    undefined,
    context,
  );

  if (!items.length) return 'There are no finished todos.';

  const older = total - items.length;

  return [
    ...items.map((todo) => todoLine(todo)),
    ...(older ? [`And ${older} older ones.`] : []),
  ].join('\n');
};

const dueOf = ({ now }: OwnerPlanning, { dueAt: due, dueInMinutes: minutes }: TodosArgs) => {
  if (minutes === undefined) return due;

  if (due !== undefined) throw new Error('Give `dueAt` or `dueInMinutes`, not both.');

  return new Date(now() + minutes * 60_000).toISOString();
};

const TODO_ACTIONS: Record<TodosArgs['action'], TodoAct> = {
  list: async (planning, args, context) => {
    if (args.id) return todoLine(await namedTodo(planning, args, context), true);

    if (args.done) return doneLines(planning, context);

    const todos = await planning.todos.listTodos(undefined, context);

    return todos.length
      ? todos.map((todo) => todoLine(todo)).join('\n')
      : 'There are no open todos.';
  },
  add: async (planning, args, context) => {
    const due = dueOf(planning, args);

    const todo = await planning.todos.createTodo(
      {
        title: requireField(args.title, 'add', 'title'),
        notes: args.notes ?? '',
        ...(due ? { dueAt: due, timeZone: args.timeZone ?? localTimeZone() } : {}),
      },
      undefined,
      context,
    );

    return `Added ${todoLine(todo)}`;
  },
  edit: async (planning, args, context) => {
    const todo = await namedTodo(planning, args, context);

    const edited = await planning.todos.editTodo(
      todo.id,
      editOf(todo, { ...args, dueAt: dueOf(planning, args) }),
      undefined,
      context,
      false,
    );

    return `Now ${todoLine(edited)}${todo.repeat && !edited.repeat ? '\n  no longer repeats' : ''}`;
  },
  complete: async (planning, args, context) => {
    const { id, revision } = await namedTodo(planning, args, context);
    const done = await planning.todos.completeTodo(id, { revision }, undefined, context);

    return `Done: ${done.title}${done.repeat ? '. It repeats, so the next one is on the list.' : ''}`;
  },
  reopen: async (planning, args, context) => {
    const { id, revision } = await namedTodo(planning, args, context);
    const open = await planning.todos.reopenTodo(id, { revision }, undefined, context);

    return `Open again: ${open.title}`;
  },
  delete: async (planning, args, context) => {
    const { id, title: gone, revision } = await namedTodo(planning, args, context);

    await planning.todos.deleteTodo(id, { revision }, undefined, context);

    return `Deleted: ${gone}`;
  },
};

const todosTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('todos'),
    description: [
      "Keep the owner's todo list, which the app and the frame show. Pick what to do with `action`.",
      '`list` lists the open todos in their order, with ids, due times and the start of their notes, or the whole of one with `id`. With `done: true` it lists the finished ones instead, the latest first.',
      '`add` adds a todo with `title` and optional `notes`. Give `dueAt` when it has a due date, at 17:00 when no time was given, or `dueInMinutes` for a time from now; leave both out when it has none. Say what you added.',
      '`edit` changes the todo with `id`, as `list` gives it, and only the fields given, like a new `dueAt`. `notes` replaces the old ones, so include what should stay.',
      '`complete` marks the todo with `id` done, once it is, and `reopen` puts a finished one back on the list. `delete` removes one for good, open or finished, when the owner no longer wants it. Say which one.',
    ].join(' '),
    parameters: schema(TodosSchema),
    execute: async (args, api, context) => {
      await requireOwnChat(api, context);

      refuseExtraFields(args.action, args, TODO_ARGS);

      return textOutput(await TODO_ACTIONS[args.action](planning, args, context));
    },
  });

type CalendarAct = (
  planning: OwnerPlanning,
  args: CalendarArgs,
  context: Context,
) => Promise<string>;

const openEvent = (planning: OwnerPlanning, args: CalendarArgs, context: Context) =>
  planning.events.getCalendarEvent(requireField(args.id, args.action, 'id'), undefined, context);

const editableEvent = ({
  id: _id,
  createdAt: _created,
  updatedAt: _updated,
  ...event
}: CalendarEvent) => event;

const editedTime = ({ time: stored }: CalendarEvent, { time, timeZone: zone }: CalendarArgs) => {
  const kept = stored.kind === 'timed' ? stored.timeZone : undefined;

  if (time) return storedTime(time, zone ?? kept);

  if (!zone) return stored;

  if (stored.kind === 'all-day') {
    throw new Error('An all-day event has no time zone. Give a new `time` to put it at an hour.');
  }

  return { ...stored, timeZone: zone };
};

const lastListed = (first: CalendarDate, { to, query }: CalendarArgs) => {
  const after = (days: number) => first.add({ days }).toString();

  if (!to) return after(query ? MAX_CALENDAR_RANGE_DAYS : LISTED_DAYS);

  if (to === first.toString()) return after(1);

  const latest = after(MAX_CALENDAR_RANGE_DAYS);

  return to > latest ? latest : to;
};

const CALENDAR_ACTIONS: Record<CalendarArgs['action'], CalendarAct> = {
  list: async (planning, args, context) => {
    const { from, to, timeZone: zone = localTimeZone() } = args;

    if (args.id) return visorEvent(await openEvent(planning, args, context), zone, true);

    const first = from ? parseDate(from) : today(zone);

    const last = lastListed(first, args);

    const range = CalendarRangeSchema.safeParse({
      start: first.toString(),
      end: last,
      timeZone: zone,
    });

    if (!range.success) throw new Error(range.error.issues[0]?.message ?? 'That range isn’t one.');

    const sources = await planning.calendars.read(range.data, undefined, context);
    const lines = eventLines(sources, zone, args.query);
    const unread = [sources.homeError, sources.googleError].flatMap((error) => error ?? []);

    return [
      ...(lines.length
        ? lines
        : [
            `Nothing ${args.query ? `with "${args.query}" ` : ''}on the calendar from ${dayText(range.data.start)} until ${dayText(range.data.end)} (exclusive).`,
          ]),
      ...(to && to > last ? [`Listed until ${dayText(last)}, the most one call covers.`] : []),
      ...unread,
      ...(unread.length ? ['So events may be missing here. Tell the owner.'] : []),
    ].join('\n');
  },
  add: async (planning, args, context) => {
    const event = await planning.events.createCalendarEvent(
      {
        title: requireField(args.title, 'add', 'title'),
        time: storedTime(requireField(args.time, 'add', 'time'), args.timeZone),
        ...(args.location ? { location: args.location } : {}),
        body: args.notes ?? '',
      },
      undefined,
      context,
    );

    return `Added ${visorEvent(event)}`;
  },
  edit: async (planning, args, context) => {
    const event = await openEvent(planning, args, context);

    const edited = await planning.events.editCalendarEvent(
      event.id,
      {
        ...editableEvent(event),
        ...(args.title === undefined ? {} : { title: args.title }),
        time: editedTime(event, args),
        ...(args.location === undefined ? {} : { location: args.location }),
        ...(args.notes === undefined ? {} : { body: args.notes }),
      },
      undefined,
      context,
    );

    return `Now ${visorEvent(edited)}`;
  },
  delete: async (planning, args, context) => {
    const { id, title: gone, revision } = await openEvent(planning, args, context);

    await planning.events.deleteCalendarEvent(id, { revision }, undefined, context);

    return `Deleted ${gone}`;
  },
};

const calendarTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('calendar'),
    description: [
      "Read and change the owner's calendars. Pick what to do with `action`.",
      "`list` lists the events on every calendar Visor shows the owner (Visor's own, Home Assistant's and Google's) with an id for each of Visor's own. Without dates it covers the next month; give `from` and `to` for others, or `query` to find an event by its name in the coming year.",
      "`add` adds an event with `title`, `time` and optional `location` and `notes` to the owner's Visor calendar, which the app and the frame show, with the owner's default reminder. Say what you added and when.",
      "`edit` changes the Visor event with `id`, as `list` gives it, and only the fields given, like a new `time`. `delete` takes it off for good. Home Assistant's and Google's events have no id and can't be changed here.",
    ].join(' '),
    parameters: schema(CalendarSchema),
    execute: async (args, api, context) => {
      await requireOwnChat(api, context);

      refuseExtraFields(args.action, args, CALENDAR_FIELDS);

      return textOutput(await CALENDAR_ACTIONS[args.action](planning, args, context));
    },
  });

const FIRST_CALLS =
  "These work as they stand, and api shows the rest: tools.todos({ action: 'add', title: 'Call the vet', dueAt: '2026-11-13T17:00:00-06:00' }), tools.calendar({ action: 'list', from: '2026-11-13', to: '2026-11-14' }) and tools.calendar({ action: 'add', title: 'Dentist', time: { kind: 'timed', start: '2026-11-13T09:00:00-06:00', end: '2026-11-13T09:45:00-06:00' } }). Both have the actions list, add, edit and delete, and todos also complete and reopen.";

export const createOwnerPlanningExtension = (planning: OwnerPlanning) =>
  defineExtension({
    name: 'durable.owner-planning',
    sections: [
      personalSection('owner-planning', async (input, context) => {
        const item = (await input.read.snapshot(ItemDoc, input.conversationId, context))?.item;
        const voice = item?.origin === 'voice';

        return [
          `Today is ${new Date(planning.now()).toLocaleDateString('en-US', { dateStyle: 'full', timeZone: localTimeZone() })}.`,
          `You keep the owner's todos and calendar with the todos and calendar tools, ${voice ? LOADED : howToReach(input)}.`,
          ...(!voice && offersCodemode(input) ? [FIRST_CALLS] : []),
        ].join(' ');
      }),
    ],
    tools: [todosTool(planning), calendarTool(planning)],
  });
