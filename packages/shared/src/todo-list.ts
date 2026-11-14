import * as z from 'zod/mini';

import { CronScheduleSchema, TimeZoneSchema } from './crons';
import { ConversationKeysSchema, WebUrlsSchema } from './links';
import { LOCAL_TASK_ID } from './tasks/local-tasks';

export const TODO_ID = /^todo-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const RevisionSchema = z.int().check(z.gte(0));
const InstantSchema = z.iso.datetime({ offset: true }).check(z.maxLength(40));
/** A to-do repeats on the same schedules a cron uses, except once. */
const TodoRepeatSchema = CronScheduleSchema.check(z.refine((schedule) => schedule.kind !== 'once'));

const TODO_FIELDS = {
  title: z.string().check(z.maxLength(300), z.trim(), z.minLength(1)),
  /** Markdown text. */
  notes: z.string().check(z.maxLength(30000)),
  dueAt: z.optional(InstantSchema),
  timeZone: z.optional(TimeZoneSchema),
  repeat: z.optional(TodoRepeatSchema),
  conversationKeys: z.optional(ConversationKeysSchema),
  urls: z.optional(WebUrlsSchema),
};

const repeatHasDate = (todo: { repeat?: unknown; dueAt?: string; timeZone?: string }) =>
  !todo.repeat || Boolean(todo.dueAt && todo.timeZone);

export const TodoInputSchema = z.strictObject(TODO_FIELDS).check(z.refine(repeatHasDate));

export type TodoInput = z.infer<typeof TodoInputSchema>;

/** An edit sends the whole to-do, with the revision it was made from. */
export const TodoEditSchema = z
  .strictObject({ ...TODO_FIELDS, revision: RevisionSchema })
  .check(z.refine(repeatHasDate));

export type TodoEdit = z.infer<typeof TodoEditSchema>;

/** Deleting, completing, reopening or starting a to-do names its current revision. */
export const TodoRevisionSchema = z.strictObject({ revision: RevisionSchema });

export type TodoRevision = z.infer<typeof TodoRevisionSchema>;

/** Moves a to-do in the list, before another one or to the end. */
export const TodoMoveSchema = z.strictObject({
  beforeId: z.nullable(z.string().check(z.regex(TODO_ID))),
});

export type TodoMove = z.infer<typeof TodoMoveSchema>;

export const TodoSchema = z
  .strictObject({
    ...TODO_FIELDS,
    id: z.string().check(z.regex(TODO_ID)),
    revision: RevisionSchema,
    completedAt: z.optional(InstantSchema),
    /** The Board task "Start as workflow" made from this to-do. */
    workflow: z.optional(z.string().check(z.regex(LOCAL_TASK_ID))),
    /** The linked instance that task runs on, when it isn't this one. */
    workflowOn: z.optional(z.url({ protocol: /^https$/ }).check(z.maxLength(300))),
    /** A repeating to-do's first occurrence, which every later one is derived from. */
    series: z.optional(z.string().check(z.regex(TODO_ID))),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .check(z.refine(repeatHasDate));

export type Todo = z.infer<typeof TodoSchema>;

/**
 * A to-do's series: a repeating one's first occurrence, which every later one names, or else its
 * own id. Schedules and links match a to-do by it, so they follow a repeating one to its next
 * occurrence.
 */
export const todoSeries = (todo: Pick<Todo, 'id' | 'series'>) => todo.series ?? todo.id;

/**
 * The to-do a schedule or link naming `id` means now: that to-do while it's open, or else the open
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

/** How long a completed to-do stays in the dashboard, beside the open ones. */
export const RECENT_DONE_MS = 7 * 24 * 60 * 60_000;

/** Whether a to-do belongs in the dashboard at `now`: open, or completed within the last week. */
export const recentTodo = (todo: Pick<Todo, 'completedAt'>, now: number) =>
  !todo.completedAt || now - Date.parse(todo.completedAt) < RECENT_DONE_MS;

export const TODO_PAGE = 50;

/** As many to-dos as one look-up by id names. */
export const TODO_LOOKUP_MAX = 50;

/** A page of completed to-dos, the latest completed first; `cursor` is the last page's `next`. */
export const TodoDoneQuerySchema = z.object({
  limit: z._default(z.coerce.number().check(z.int(), z.minimum(1), z.maximum(200)), TODO_PAGE),
  cursor: z.optional(z.string().check(z.maxLength(200))),
});

export type TodoDoneQuery = z.infer<typeof TodoDoneQuerySchema>;

export const TodoPageSchema = z.object({
  items: z.array(TodoSchema),
  /** Every completed to-do, on this page and the others. */
  total: z.number(),
  next: z.optional(z.string()),
});

export type TodoPage = z.infer<typeof TodoPageSchema>;

const TodoIdSchema = z.string().check(z.regex(TODO_ID));

/**
 * To-dos by id, open or completed, for a page that names one the dashboard doesn't carry. One the
 * answer leaves out was deleted; a completed one is still there.
 */
export const TodoLookupQuerySchema = z.object({
  ids: z.pipe(
    z.pipe(
      z.union([TodoIdSchema, z.array(TodoIdSchema)]),
      z.transform((ids) => (typeof ids === 'string' ? [ids] : ids)),
    ),
    z.array(TodoIdSchema).check(z.minLength(1), z.maxLength(TODO_LOOKUP_MAX)),
  ),
});

export const TodoLookupSchema = z.object({ items: z.array(TodoSchema) });
