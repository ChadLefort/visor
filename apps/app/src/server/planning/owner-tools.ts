import type { Context } from '@earendil-works/chord/context';
import { defineExtension, defineTool } from '@earendil-works/pi-durable';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';
import type { Schema } from '@earendil-works/pi-schema';
import {
  CalendarDateSchema,
  CalendarEventInputSchema,
  CalendarRangeSchema,
} from '@visor/shared/calendar/calendar';
import type { CalendarEventInput } from '@visor/shared/calendar/calendar';
import type { CalendarSources } from '@visor/shared/calendar/calendar-sources';
import { TimeZoneSchema } from '@visor/shared/crons/crons';
import { objectKeys } from '@visor/shared/object-keys';
import { TODO_ID, TodoInputSchema } from '@visor/shared/todos/todo-list';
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
  todos: Pick<TodoActions, 'listTodos' | 'createTodo' | 'completeTodo'>;
  events: Pick<CalendarActions, 'createCalendarEvent'>;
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
    ...sources.events.map((event) => ({ from: 'Visor', event })),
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
    dueAt.check(z.describe('When it is due, with its UTC offset, like 2026-11-13T17:00:00-06:00.')),
  ),
  timeZone: z.optional(timeZone.check(z.describe('An IANA zone, like America/Chicago.'))),
  id: z.optional(z.string().check(z.regex(TODO_ID))),
});

type TodosArgs = z.infer<typeof TodosSchema>;

const TODO_FIELDS: Record<TodosArgs['action'], ReadonlySet<string>> = {
  list: new Set(),
  add: new Set(['title', 'notes', 'dueAt', 'timeZone']),
  complete: new Set(['id']),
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

const AddEventSchema = z.strictObject({
  title: CalendarEventInputSchema.shape.title,
  time: EventTimeSchema,
  location: z.optional(CalendarEventInputSchema.shape.location),
  notes: z.optional(CalendarEventInputSchema.shape.body),
});

const storedTime = (time: z.infer<typeof EventTimeSchema>): CalendarTime =>
  time.kind === 'timed'
    ? { ...time, start: new Date(time.start).toISOString(), end: new Date(time.end).toISOString() }
    : time;

const schema = <T extends z.ZodMiniType>(type: T) => z.toJSONSchema(type) as Schema<z.infer<T>>;

type TodoAct = (planning: OwnerPlanning, args: TodosArgs, context: Context) => Promise<string>;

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
  complete: async (planning, args, context) => {
    const id = requireField(args.id, 'complete', 'id');

    const todo = (await planning.todos.listTodos(undefined, context)).find(
      (each) => each.id === id,
    );

    if (!todo) throw new Error(`There's no todo ${id}. List them with the list action.`);

    const done = await planning.todos.completeTodo(
      id,
      { revision: todo.revision },
      undefined,
      context,
    );

    return `Done: ${done.title}`;
  },
};

const todosTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('todos'),
    description: [
      "Keep the owner's todo list, which the app and the frame show. Pick what to do with `action`.",
      '`list` lists the todos in their order, with ids, due times and the first line of their notes. Done ones say so.',
      "`add` adds a todo with `title` and optional `notes`. Give `dueAt` and `timeZone` together when it has a time; leave both out when it doesn't. Say what you added.",
      '`complete` marks the todo with `id`, as `list` gives it, done. Say which one.',
    ].join(' '),
    parameters: schema(TodosSchema),
    execute: async (args, api, context) => {
      await requireOwnChat(api, context);

      refuseExtraFields(args.action, args, TODO_FIELDS);

      return textOutput(await TODO_ACTIONS[args.action](planning, args, context));
    },
  });

const listEventsTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('calendar_list'),
    description:
      "List the events on every calendar Visor shows the owner (Visor's own, Home Assistant's and Google's) between two dates, the end date exclusive.",
    parameters: schema(CalendarRangeSchema),
    replay: 'safe',
    execute: async (range, api, context) => {
      await requireOwnChat(api, context);

      const lines = eventLines(await planning.calendars.read(range, undefined, context));

      return textOutput(lines.length ? lines.join('\n') : 'Nothing on the calendar then.');
    },
  });

const addEventTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('calendar_add'),
    description:
      "Add an event to the owner's Visor calendar, which the app and the frame show, with the owner's default reminder. Say what you added and when.",
    parameters: schema(AddEventSchema),
    execute: async ({ notes, time: said, ...fields }, api, context) => {
      await requireOwnChat(api, context);

      const event = await planning.events.createCalendarEvent(
        { ...fields, time: storedTime(said), body: notes ?? '' },
        undefined,
        context,
      );

      return textOutput(`Added ${event.title}: ${timeText(event.time)}`);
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

        return `You keep the owner's todos and calendar with the todos tool, calendar_list and calendar_add${loaded}.`;
      }),
    ],
    tools: [todosTool(planning), listEventsTool(planning), addEventTool(planning)],
  });
