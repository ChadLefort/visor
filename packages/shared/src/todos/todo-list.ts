import * as z from 'zod/mini';

import { CronScheduleSchema, EVERY_DAY, TimeZoneSchema } from '../crons/crons';
import { JIRA_KEY, ticketProjectKey } from '../jira/jira-panel';
import { KeySchema } from '../link/link';
import { ModelChoiceSchema } from '../models/model-options';
import { LOCAL_TASK_ID } from '../tasks/local-tasks';
import { WorkflowIdSchema } from '../workflow/workflow-config';
import { ConversationKeysSchema, WebUrlsSchema } from './planning-links';

export const TODO_ID = /^todo-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const RevisionSchema = z.int().check(z.gte(0));
/** One press of Start, the same on every retry of it. */
export const AttemptSchema = z.string().check(z.regex(/^[a-z0-9-]{1,40}$/));
const InstantSchema = z.iso.datetime({ offset: true }).check(z.maxLength(40));
const TodoRepeatSchema = CronScheduleSchema.check(z.refine((schedule) => schedule.kind !== 'once'));

const InstanceUrlSchema = z.url({ protocol: /^https$/ }).check(z.maxLength(300));

const StartedSchema = z.strictObject({
  key: KeySchema,
  at: InstantSchema,
  attempt: z.optional(AttemptSchema),
});

export const MAX_STARTS = 50;

const TodoStartSchema = z.strictObject({
  /** A plain chat, whatever the todo links. */
  chat: z.optional(z.literal(true)),
  /** The workflow its staged work follows; unset is the one its ticket or project picks. */
  workflow: z.optional(WorkflowIdSchema),
  model: z.optional(ModelChoiceSchema),
  instance: z.optional(InstanceUrlSchema),
});

export type TodoStart = z.infer<typeof TodoStartSchema>;

export const MAX_TODO_TITLE = 300;
export const MAX_TODO_NOTES = 30_000;

export const TODO_FIELDS = {
  title: z.string().check(z.maxLength(MAX_TODO_TITLE), z.trim(), z.minLength(1)),
  notes: z.string().check(z.maxLength(MAX_TODO_NOTES)),
  dueAt: z.optional(InstantSchema),
  timeZone: z.optional(TimeZoneSchema),
  repeat: z.optional(TodoRepeatSchema),
  conversationKeys: z.optional(ConversationKeysSchema),
  urls: z.optional(WebUrlsSchema),
  ticket: z.optional(z.string().check(z.regex(JIRA_KEY))),
  project: z.optional(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  start: z.optional(TodoStartSchema),
};

export const repeatHasDate = (todo: { repeat?: unknown; dueAt?: string; timeZone?: string }) =>
  !todo.repeat || Boolean(todo.dueAt && todo.timeZone);

export const TodoInputSchema = z.strictObject(TODO_FIELDS).check(z.refine(repeatHasDate));

type TodoRepeat = z.infer<typeof TodoRepeatSchema>;

export type TodoRepeatKind = 'never' | 'daily' | 'weekly' | 'monthly' | 'custom';

export const todoRepeatKind = (repeat: TodoRepeat | undefined): TodoRepeatKind => {
  if (!repeat) return 'never';

  if (repeat.kind === 'weekly') return repeat.days.length === 7 ? 'daily' : 'weekly';

  return repeat.kind === 'monthly' ? 'monthly' : 'custom';
};

// oxlint-disable-next-line visor/comments -- callers pass calendar parts in the todo's zone
/** `due` is the todo's due date in its time zone: `weekday` from 0 for Sunday, `time` as HH:MM. */
export const todoRepeatSchedule = (
  kind: TodoRepeatKind,
  due: { weekday: number; day: number; time: string },
  current: TodoRepeat | undefined,
): TodoRepeat | undefined => {
  switch (kind) {
    case 'never':
      return undefined;
    case 'custom':
      return current;
    case 'daily':
      return { kind: 'weekly', days: EVERY_DAY, times: [due.time] };
    case 'weekly':
      return { kind: 'weekly', days: [due.weekday], times: [due.time] };
    case 'monthly':
      return { kind: 'monthly', day: due.day, times: [due.time] };
  }
};

export type TodoInput = z.infer<typeof TodoInputSchema>;

export const TodoSchema = z
  .strictObject({
    ...TODO_FIELDS,
    id: z.string().check(z.regex(TODO_ID)),
    revision: RevisionSchema,
    completedAt: z.optional(InstantSchema),
    workflow: z.optional(z.string().check(z.regex(LOCAL_TASK_ID))),
    workflowOn: z.optional(InstanceUrlSchema),
    /**
     * The runs Start made for it on this instance, oldest first. Each instance answers for its own
     * runs, so sync never carries it; a repeating todo's next occurrence starts without it.
     */
    started: z.optional(z.array(StartedSchema).check(z.maxLength(MAX_STARTS))),
    /**
     * The linked instances this one asked to start it, which may hold a run for it. This
     * instance's own, like `started`.
     */
    asked: z.optional(z.array(InstanceUrlSchema).check(z.maxLength(20))),
    /**
     * The owner wrote its title and notes in this instance's app, so Start here sends them as the
     * owner's message, reading skills, workflows and mentions in them. Text anyone else wrote, an
     * agent or another instance, goes word for word. Sync never carries it.
     */
    ownerWrote: z.optional(z.literal(true)),
    series: z.optional(z.string().check(z.regex(TODO_ID))),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .check(z.refine(repeatHasDate));

export type Todo = z.infer<typeof TodoSchema>;

export const todoProject = (
  todo: Pick<Todo, 'project' | 'ticket'>,
  jiraProjects: Readonly<Record<string, readonly string[]>> | undefined,
) => todo.project ?? (todo.ticket ? jiraProjects?.[ticketProjectKey(todo.ticket)]?.[0] : undefined);

/**
 * Where a todo's agent work stands, and the conversation that says so. `finished` is work that
 * ended, in the conversation a press now opens, or for a chat, follows on from with another.
 */
export type TodoProgress =
  | { state: 'not-started' }
  | { state: 'in-progress' | 'needs-you'; key: string }
  | { state: 'finished'; key: string };

/**
 * Where a todo's agent work stands on any linked instance: here, or `on` the one it's going on or
 * finished on. An instance that doesn't answer leaves it unknown there rather than not started.
 */
export const TodoWorkSchema = z.union([
  z.object({ state: z.literal('not-started') }),
  z.object({
    state: z.enum(['in-progress', 'needs-you']),
    key: KeySchema,
    on: z.optional(InstanceUrlSchema),
  }),
  z.object({ state: z.literal('finished'), key: KeySchema, on: z.optional(InstanceUrlSchema) }),
  z.object({ state: z.literal('unknown'), on: InstanceUrlSchema }),
]);

export type TodoWork = z.infer<typeof TodoWorkSchema>;

export const isGoing = (
  work: TodoWork | undefined,
): work is Extract<TodoWork, { state: 'in-progress' | 'needs-you' }> =>
  work?.state === 'in-progress' || work?.state === 'needs-you';

export const preferredWork = (
  here: TodoWork | undefined,
  there: TodoWork | undefined,
): TodoWork => {
  if (isGoing(here)) return here;

  if (isGoing(there) || there?.state === 'unknown') return there;

  return here?.state === 'finished' ? here : (there ?? here ?? { state: 'not-started' });
};

/**
 * A todo's series: a repeating one's first occurrence, which every later one names, or else its
 * own id. Schedules and links match a todo by it, so they follow a repeating one to its next
 * occurrence.
 */
export const todoSeries = (todo: Pick<Todo, 'id' | 'series'>) => todo.series ?? todo.id;

/**
 * The todo a schedule or link naming `id` means now: that todo while it's open, or else the open
 * occurrence of its series, found even once the one named is completed or deleted. The server
 * resolves its references the same way.
 */
export const linkedTodo = <T extends Pick<Todo, 'id' | 'series' | 'completedAt'>>(
  todos: readonly T[],
  id: string,
) => {
  const named = todos.find((todo) => todo.id === id);

  if (named && !named.completedAt) return named;

  const series = named ? todoSeries(named) : id;

  return todos.find((todo) => !todo.completedAt && todoSeries(todo) === series) ?? named;
};

export const linkableTodos = <T extends Pick<Todo, 'id' | 'series' | 'completedAt'>>(
  todos: readonly T[],
  linkedIds: readonly string[],
) => {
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

export const RECENT_DONE_MS = 7 * 24 * 60 * 60_000;

export const recentTodo = (todo: Pick<Todo, 'completedAt'>, now: number) =>
  !todo.completedAt || now - Date.parse(todo.completedAt) < RECENT_DONE_MS;

export const TODO_PAGE = 50;

export const TODO_LOOKUP_MAX = 50;

export const TodoPageSchema = z.object({
  items: z.array(TodoSchema),
  total: z.number(),
  next: z.optional(z.string()),
});

export type TodoPage = z.infer<typeof TodoPageSchema>;
