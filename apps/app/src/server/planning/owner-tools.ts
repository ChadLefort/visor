import type { Context } from '@earendil-works/chord/context';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { Schema } from '@earendil-works/pi-schema';
import {
  CalendarDateSchema,
  CalendarEventInputSchema,
  CalendarEventSchema,
  CalendarRangeSchema,
} from '@visor/shared/calendar/calendar';
import type { CalendarEvent, CalendarEventInput } from '@visor/shared/calendar/calendar';
import type { CalendarSources } from '@visor/shared/calendar/calendar-sources';
import { TimeZoneSchema } from '@visor/shared/crons/crons';
import { objectKeys } from '@visor/shared/object-keys';
import { TODO_FIELDS, TODO_ID, TodoInputSchema } from '@visor/shared/todos/todo-list';
import type { Todo } from '@visor/shared/todos/todo-list';
import { TOOL_CATALOG, toolRegistration } from '@visor/shared/tools/tool-catalog';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '~/server/auth/principal';
import type { CalendarActions } from '~/server/calendar/actions';
import type { CalendarSourcesReader } from '~/server/calendar/sources';
import { personalSection, requirePersonal } from '~/server/chats/capabilities';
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

/** The owner's own chats only, and never a sandboxed one: the sandbox keeps private plans out. */
const requireOwnChat = async (api: ToolExecutionApi, context: Context) => {
  await requirePersonal(api, api.conversationId, WHAT, context);

  if (await sandboxedConversation(api, context)) {
    throw new Error("A sandboxed chat can't reach the owner's todos or calendar.");
  }
};

export type OwnerPlanning = {
  todos: Pick<TodoActions, 'listTodos' | 'createTodo' | 'editTodo' | 'completeTodo' | 'deleteTodo'>;
  events: Pick<
    CalendarActions,
    'createCalendarEvent' | 'getCalendarEvent' | 'editCalendarEvent' | 'deleteCalendarEvent'
  >;
  calendars: Pick<CalendarSourcesReader, 'read'>;
};

export const ownerPlanning = (
  late: FeatureContext,
  { owner, now }: { owner?: OwnerPrincipal; now?: () => number },
  events: OwnerPlanning['events'],
  calendars: OwnerPlanning['calendars'],
): OwnerPlanning => ({ todos: createTodoActions({ ...late, owner, now }), events, calendars });

const todoLine = (todo: Todo) =>
  [
    `${todo.id}: ${todo.title}${todo.completedAt ? ' (done)' : ''}`,
    ...(todo.dueAt ? [`  due ${todo.dueAt}${todo.timeZone ? `, ${todo.timeZone}` : ''}`] : []),
    ...(todo.notes ? [`  notes: ${todo.notes.split('\n')[0]}`] : []),
  ].join('\n');

/** Visor's event times carry their zone; Home Assistant's and Google's timed ones don't. */
type EventTime = CalendarTime | CalendarSources['home'][number]['time'];

const timeText = (time: EventTime) =>
  time.kind === 'timed'
    ? `${time.start} to ${time.end}${'timeZone' in time ? `, ${time.timeZone}` : ''}`
    : `all day from ${time.startDate} until ${time.endDate} (exclusive)`;

const eventLines = (sources: CalendarSources) =>
  [
    ...sources.events.map((event) => ({ from: `Visor, ${event.id}`, event })),
    ...sources.home.map((event) => ({ from: 'Home Assistant', event })),
    ...(sources.google ?? []).map((event) => ({ from: 'Google', event })),
  ]
    .toSorted((a, b) => startOf(a.event.time).localeCompare(startOf(b.event.time)))
    .map(({ from, event }) => `${event.title}: ${timeText(event.time)} (${from})`);

const startOf = (time: EventTime) => (time.kind === 'timed' ? time.start : time.startDate);

const { title, notes, dueAt, timeZone } = TodoInputSchema.shape;

const TodosSchema = z.strictObject({
  action: z.enum(objectKeys(TOOL_CATALOG.todos.actions)),
  title: z.optional(title),
  notes: z.optional(notes),
  dueAt: z.optional(
    z
      .nullable(dueAt)
      .check(
        z.describe(
          'When it is due, with its UTC offset, like 2026-11-13T17:00:00-06:00. In an edit, null takes the time off.',
        ),
      ),
  ),
  timeZone: z.optional(timeZone.check(z.describe('An IANA zone, like America/Chicago.'))),
  id: z.optional(z.string().check(z.regex(TODO_ID))),
});

type TodosArgs = z.infer<typeof TodosSchema>;

const TODO_ARGS: Record<TodosArgs['action'], ReadonlySet<string>> = {
  list: new Set(),
  add: new Set(['title', 'notes', 'dueAt', 'timeZone']),
  edit: new Set(['id', 'title', 'notes', 'dueAt', 'timeZone']),
  complete: new Set(['id']),
  delete: new Set(['id']),
};

const OffsetInstant = z.iso
  .datetime({ offset: true })
  .check(z.describe('With its UTC offset, like 2026-11-17T15:00:00-06:00.'));

// Times as a person says them; Visor keeps them in UTC.
const EventTimeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('timed'),
    start: OffsetInstant,
    end: OffsetInstant,
    timeZone: TimeZoneSchema.check(z.describe('An IANA zone, like America/Chicago.')),
  }),
  z.strictObject({
    kind: z.literal('all-day'),
    startDate: CalendarDateSchema,
    endDate: CalendarDateSchema.check(z.describe('The day after the last day.')),
  }),
]);

const { start, end, timeZone: rangeZone } = CalendarRangeSchema.shape;

const CalendarSchema = z.strictObject({
  action: z.enum(objectKeys(TOOL_CATALOG.calendar.actions)),
  start: z.optional(start),
  end: z.optional(end.check(z.describe('The day after the last day.'))),
  timeZone: z.optional(rangeZone.check(z.describe('An IANA zone, like America/Chicago.'))),
  title: z.optional(CalendarEventInputSchema.shape.title),
  time: z.optional(EventTimeSchema),
  location: z.optional(CalendarEventInputSchema.shape.location),
  notes: z.optional(CalendarEventInputSchema.shape.body),
  id: z.optional(CalendarEventSchema.shape.id),
});

type CalendarArgs = z.infer<typeof CalendarSchema>;

const CALENDAR_FIELDS: Record<CalendarArgs['action'], ReadonlySet<string>> = {
  list: new Set(['start', 'end', 'timeZone']),
  add: new Set(['title', 'time', 'location', 'notes']),
  edit: new Set(['id', 'title', 'time', 'location', 'notes']),
  delete: new Set(['id']),
};

const storedTime = (time: z.infer<typeof EventTimeSchema>): CalendarTime =>
  time.kind === 'timed'
    ? { ...time, start: new Date(time.start).toISOString(), end: new Date(time.end).toISOString() }
    : time;

const schema = <T extends z.ZodMiniType>(type: T) => z.toJSONSchema(type) as Schema<z.infer<T>>;

type TodoAct = (planning: OwnerPlanning, args: TodosArgs, context: Context) => Promise<string>;

const openTodo = async (planning: OwnerPlanning, args: TodosArgs, context: Context) => {
  const id = requireField(args.id, args.action, 'id');
  const todo = (await planning.todos.listTodos(undefined, context)).find((each) => each.id === id);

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
    ...(due === undefined ? {} : { dueAt: due ?? undefined }),
    ...(due === null ? { timeZone: undefined, repeat: undefined } : {}),
    revision: todo.revision,
  });
};

const TODO_ACTIONS: Record<TodosArgs['action'], TodoAct> = {
  list: async (planning, _args, context) => {
    const todos = await planning.todos.listTodos(undefined, context);

    return todos.length ? todos.map(todoLine).join('\n') : 'There are no todos.';
  },
  add: async (planning, { title: said, notes: written, dueAt: due, timeZone: zone }, context) => {
    const todo = await planning.todos.createTodo(
      {
        title: requireField(said, 'add', 'title'),
        notes: written ?? '',
        ...(due ? { dueAt: due } : {}),
        ...(zone ? { timeZone: zone } : {}),
      },
      undefined,
      context,
    );

    return `Added ${todoLine(todo)}`;
  },
  edit: async (planning, args, context) => {
    const todo = await openTodo(planning, args, context);

    const edited = await planning.todos.editTodo(
      todo.id,
      editOf(todo, args),
      undefined,
      context,
      false,
    );

    return `Now ${todoLine(edited)}`;
  },
  complete: async (planning, args, context) => {
    const { id, revision } = await openTodo(planning, args, context);
    const done = await planning.todos.completeTodo(id, { revision }, undefined, context);

    return `Done: ${done.title}`;
  },
  delete: async (planning, args, context) => {
    const { id, title: gone, revision } = await openTodo(planning, args, context);

    await planning.todos.deleteTodo(id, { revision }, undefined, context);

    return `Deleted: ${gone}`;
  },
};

const todosTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('todos'),
    description: [
      "Keep the owner's todo list, which the app and the frame show. Pick what to do with `action`.",
      '`list` lists the todos in their order, with ids, due times and the first line of their notes. Done ones say so.',
      "`add` adds a todo with `title` and optional `notes`. Give `dueAt` and `timeZone` together when it has a time; leave both out when it doesn't. Say what you added.",
      '`edit` changes the todo with `id`, as `list` gives it, and only the fields given, like a new `dueAt`.',
      '`complete` marks the todo with `id` done, once it is. `delete` takes it off the list for good, when the owner no longer wants it. Say which one.',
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

const CALENDAR_ACTIONS: Record<CalendarArgs['action'], CalendarAct> = {
  list: async (planning, args, context) => {
    const range = CalendarRangeSchema.safeParse({
      start: requireField(args.start, 'list', 'start'),
      end: requireField(args.end, 'list', 'end'),
      timeZone: requireField(args.timeZone, 'list', 'timeZone'),
    });

    if (!range.success) throw new Error(range.error.issues[0]?.message ?? 'That range isn’t one.');

    const lines = eventLines(await planning.calendars.read(range.data, undefined, context));

    return lines.length ? lines.join('\n') : 'Nothing on the calendar then.';
  },
  add: async (planning, args, context) => {
    const event = await planning.events.createCalendarEvent(
      {
        title: requireField(args.title, 'add', 'title'),
        time: storedTime(requireField(args.time, 'add', 'time')),
        ...(args.location ? { location: args.location } : {}),
        body: args.notes ?? '',
      },
      undefined,
      context,
    );

    return `Added ${event.title}: ${timeText(event.time)}`;
  },
  edit: async (planning, args, context) => {
    const event = await openEvent(planning, args, context);

    const edited = await planning.events.editCalendarEvent(
      event.id,
      {
        ...editableEvent(event),
        ...(args.title === undefined ? {} : { title: args.title }),
        ...(args.time === undefined ? {} : { time: storedTime(args.time) }),
        ...(args.location === undefined ? {} : { location: args.location }),
        ...(args.notes === undefined ? {} : { body: args.notes }),
      },
      undefined,
      context,
    );

    return `Now ${edited.title}: ${timeText(edited.time)}`;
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
      "`list` lists the events on every calendar Visor shows the owner (Visor's own, Home Assistant's and Google's) from the `start` date until the `end` date, exclusive, in `timeZone`, with an id for each of Visor's own.",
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

export const createOwnerPlanningExtension = (planning: OwnerPlanning) =>
  defineExtension({
    name: 'durable.owner-planning',
    sections: [
      // A voice chat starts with them loaded; other chats load them with tool_search.
      personalSection('owner-planning', async (input, context) => {
        const item = (await input.read.snapshot(ItemDoc, input.conversationId, context))?.item;
        const loaded = item?.origin === 'voice' ? '' : ', loaded with tool_search';

        return `You keep the owner's todos and calendar with the todos and calendar tools${loaded}.`;
      }),
    ],
    tools: [todosTool(planning), calendarTool(planning)],
  });
