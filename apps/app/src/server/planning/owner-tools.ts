import type { Context } from '@earendil-works/chord/context';
import { defineExtension, defineTool, type ToolExecutionApi } from '@earendil-works/pi-durable';
import { obj, type Schema } from '@earendil-works/pi-schema';
import {
  CalendarDateSchema,
  type CalendarEventInput,
  CalendarEventInputSchema,
  CalendarRangeSchema,
} from '@visor/shared/calendar';
import type { CalendarSources } from '@visor/shared/calendar-sources';
import { TimeZoneSchema } from '@visor/shared/crons';
import { type Todo, TODO_ID, TodoInputSchema } from '@visor/shared/todo-list';
import { toolRegistration } from '@visor/shared/tool-catalog';
import * as z from 'zod/mini';

import type { OwnerPrincipal } from '@/server/auth/principal';
import type { CalendarActions } from '@/server/calendar/actions';
import type { CalendarSourcesReader } from '@/server/calendar/sources';
import { personalSection, requirePersonal } from '@/server/chats/capabilities';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { sandboxedConversation } from '@/server/sandbox/tools';
import { createTodoActions, type TodoActions } from '@/server/todos/actions';
import { textOutput } from '@/server/tools/text-output';
import { ItemDoc } from '@/server/workflow/documents';

const WHAT = 'To-do and calendar tools';

type CalendarTime = CalendarEventInput['time'];

/** The owner's own chats only, and never a sandboxed one: the sandbox keeps private plans out. */
const requireOwnChat = async (api: ToolExecutionApi, context: Context) => {
  await requirePersonal(api, api.conversationId, WHAT, context);

  if (await sandboxedConversation(api, context))
    throw new Error("A sandboxed chat can't reach the owner's to-dos or calendar.");
};

/** The owner's to-dos and calendar, which the app, the frame and Today all show. */
export type OwnerPlanning = {
  todos: Pick<TodoActions, 'listTodos' | 'createTodo' | 'completeTodo'>;
  events: Pick<CalendarActions, 'createCalendarEvent'>;
  calendars: Pick<CalendarSourcesReader, 'read'>;
};

/** The same to-dos, owner's calendar and calendar sources the app's pages use. */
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

// Every calendar Visor reads, as the frame's Today shows them.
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

const AddTodoSchema = z.strictObject({
  title,
  notes: z.optional(notes),
  dueAt: z.optional(
    dueAt.check(z.describe('When it is due, with its UTC offset, like 2026-11-13T17:00:00-06:00.')),
  ),
  timeZone: z.optional(timeZone.check(z.describe('An IANA zone, like America/Chicago.'))),
});

const CompleteSchema = z.strictObject({ id: z.string().check(z.regex(TODO_ID)) });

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

const listTodosTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('todo_list'),
    description:
      "List the owner's to-dos in their order, with ids, due times and the first line of their notes. Done ones say so.",
    parameters: obj({}),
    replay: 'safe',
    execute: async (_args, api, context) => {
      await requireOwnChat(api, context);

      const todos = await planning.todos.listTodos(undefined, context);

      return textOutput(todos.length ? todos.map(todoLine).join('\n') : 'There are no to-dos.');
    },
  });

const addTodoTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('todo_add'),
    description:
      "Add a to-do to the owner's list, which the app and the frame show. Give dueAt and timeZone together when it has a time; leave both out when it doesn't. Say what you added.",
    parameters: schema(AddTodoSchema),
    execute: async ({ notes, ...fields }, api, context) => {
      await requireOwnChat(api, context);

      const todo = await planning.todos.createTodo(
        { ...fields, notes: notes ?? '' },
        undefined,
        context,
      );

      return textOutput(`Added ${todoLine(todo)}`);
    },
  });

const completeTodoTool = (planning: OwnerPlanning) =>
  defineTool({
    ...toolRegistration('todo_complete'),
    description: "Mark one of the owner's to-dos done, by the id todo_list gives. Say which one.",
    parameters: schema(CompleteSchema),
    execute: async ({ id }, api, context) => {
      await requireOwnChat(api, context);

      const todo = (await planning.todos.listTodos(undefined, context)).find(
        (each) => each.id === id,
      );

      if (!todo) throw new Error(`There's no to-do ${id}. List them with todo_list.`);

      const done = await planning.todos.completeTodo(
        id,
        { revision: todo.revision },
        undefined,
        context,
      );

      return textOutput(`Done: ${done.title}`);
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

/** The owner's to-dos and calendar for their own chats, the day's voice chat among them. */
export const createOwnerPlanningExtension = (planning: OwnerPlanning) =>
  defineExtension({
    name: 'durable.owner-planning',
    sections: [
      // A voice chat starts with them loaded; other chats load them with tool_search.
      personalSection('owner-planning', async (input, context) => {
        const item = (await input.read.snapshot(ItemDoc, input.conversationId, context))?.item;
        const loaded = item?.origin === 'voice' ? '' : ', loaded with tool_search';

        return `You keep the owner's to-dos and calendar with todo_list, todo_add, todo_complete, calendar_list and calendar_add${loaded}.`;
      }),
    ],
    tools: [
      listTodosTool(planning),
      addTodoTool(planning),
      completeTodoTool(planning),
      listEventsTool(planning),
      addEventTool(planning),
    ],
  });
