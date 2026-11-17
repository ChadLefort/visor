import * as z from 'zod/mini';

import { CronScheduleSchema, TimeZoneSchema } from './crons';
import { JIRA_KEY } from './jira-panel';
import { KeySchema } from './link';
import { ConversationKeysSchema, WebUrlsSchema } from './links';
import { LOCAL_TASK_ID } from './tasks/local-tasks';
import { ModelChoiceSchema } from './types';
import { WorkflowIdSchema } from './workflow-config';

export const TODO_ID = /^todo-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export const RevisionSchema = z.int().check(z.gte(0));
/** One press of Start, the same on every retry of it. */
export const AttemptSchema = z.string().check(z.regex(/^[a-z0-9-]{1,40}$/));
const InstantSchema = z.iso.datetime({ offset: true }).check(z.maxLength(40));
/** A to-do repeats on the same schedules a cron uses, except once. */
const TodoRepeatSchema = CronScheduleSchema.check(z.refine((schedule) => schedule.kind !== 'once'));

/** A linked instance by its address, which is always HTTPS. */
const InstanceUrlSchema = z.url({ protocol: /^https$/ }).check(z.maxLength(300));

/** A conversation Start made here: its key, when, and the press from another instance it answered. */
const StartedSchema = z.strictObject({
  key: KeySchema,
  at: InstantSchema,
  attempt: z.optional(AttemptSchema),
});

/** As many runs as a to-do keeps a record of on one instance; the oldest go first. */
export const MAX_STARTS = 50;

/** How Start runs the to-do, chosen ahead of time; unset picks what its links say. */
const TodoStartSchema = z.strictObject({
  /** A plain chat, whatever the to-do links. */
  chat: z.optional(z.literal(true)),
  /** The workflow its staged work follows; unset is the one its ticket or project picks. */
  workflow: z.optional(WorkflowIdSchema),
  /** The model and thinking level it starts on; unset is the owner's default. */
  model: z.optional(ModelChoiceSchema),
  /** The linked instance it runs on, by its address; unset is this one. */
  instance: z.optional(InstanceUrlSchema),
});

export type TodoStart = z.infer<typeof TodoStartSchema>;

export const TODO_FIELDS = {
  title: z.string().check(z.maxLength(300), z.trim(), z.minLength(1)),
  /** Markdown text. */
  notes: z.string().check(z.maxLength(30000)),
  dueAt: z.optional(InstantSchema),
  timeZone: z.optional(TimeZoneSchema),
  repeat: z.optional(TodoRepeatSchema),
  conversationKeys: z.optional(ConversationKeysSchema),
  urls: z.optional(WebUrlsSchema),
  /** The Jira ticket Start runs, as the Jira board starts it. */
  ticket: z.optional(z.string().check(z.regex(JIRA_KEY))),
  /** The project Start works in, by its folder on this instance. */
  project: z.optional(z.string().check(z.startsWith('/'), z.maxLength(4096))),
  start: z.optional(TodoStartSchema),
};

export const repeatHasDate = (todo: { repeat?: unknown; dueAt?: string; timeZone?: string }) =>
  !todo.repeat || Boolean(todo.dueAt && todo.timeZone);

export const TodoInputSchema = z.strictObject(TODO_FIELDS).check(z.refine(repeatHasDate));

export type TodoInput = z.infer<typeof TodoInputSchema>;

export const TodoSchema = z
  .strictObject({
    ...TODO_FIELDS,
    id: z.string().check(z.regex(TODO_ID)),
    revision: RevisionSchema,
    completedAt: z.optional(InstantSchema),
    /** The Board task Start made from this to-do, whose run is its conversation. */
    workflow: z.optional(z.string().check(z.regex(LOCAL_TASK_ID))),
    /** The linked instance that task runs on, when it isn't this one. */
    workflowOn: z.optional(InstanceUrlSchema),
    /**
     * The runs Start made for it on this instance, oldest first. Each instance answers for its own
     * runs, so sync never carries it; a repeating to-do's next occurrence starts without it.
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
    /** A repeating to-do's first occurrence, which every later one is derived from. */
    series: z.optional(z.string().check(z.regex(TODO_ID))),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .check(z.refine(repeatHasDate));

export type Todo = z.infer<typeof TodoSchema>;

/** Where a to-do's agent work stands, and the conversation that says so. */
export type TodoProgress =
  { state: 'not-started' } | { state: 'in-progress' | 'needs-you'; key: string };

/**
 * Where a to-do's agent work stands on any linked instance: here, or `on` the one it's going on.
 * An instance that doesn't answer leaves it unknown there rather than not started.
 */
export type TodoWork =
  | { state: 'not-started' }
  | { state: 'in-progress' | 'needs-you'; key: string; on?: string }
  | { state: 'unknown'; on: string };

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

export const TodoPageSchema = z.object({
  items: z.array(TodoSchema),
  /** Every completed to-do, on this page and the others. */
  total: z.number(),
  next: z.optional(z.string()),
});

export type TodoPage = z.infer<typeof TodoPageSchema>;

export const TodoLookupSchema = z.object({ items: z.array(TodoSchema) });
