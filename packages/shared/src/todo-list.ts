import * as z from 'zod/mini';

import { CronScheduleSchema, TimeZoneSchema } from './crons';
import { JIRA_KEY } from './jira-panel';
import { KeySchema } from './link';
import { ConversationKeysSchema, WebUrlsSchema } from './links';
import { MAX_MESSAGE_LENGTH } from './messages';
import { LOCAL_TASK_ID } from './tasks/local-tasks';
import { isActiveTicket, ModelChoiceSchema, needsOwner, type Ticket } from './types';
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

/** A conversation Start made: its key, when, and the linked instance it runs on if not this one. */
const StartedSchema = z.strictObject({
  key: KeySchema,
  at: InstantSchema,
  on: z.optional(InstanceUrlSchema),
  attempt: z.optional(AttemptSchema),
});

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
     * The conversation Start last made, when, the linked instance it runs on when it isn't this
     * one, and the press it answered there. A repeating to-do's next occurrence starts without it.
     */
    started: z.optional(StartedSchema),
    /**
     * Starts made at once on two instances that lost to `started` when their copies met. Start
     * still answers any of them while it goes, so a press never runs beside one.
     */
    otherStarts: z.optional(z.array(StartedSchema).check(z.maxLength(10))),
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

/** What Start runs: a ticket's run, staged work in a project, or a chat. */
export type TodoStartKind = 'ticket' | 'project' | 'chat';

/**
 * What Start runs for a to-do. A Board task it already made is started rather than made again;
 * otherwise a chat when one was chosen, then its ticket, then staged work in its project or on the
 * workflow chosen, and else a chat.
 */
export const todoStartKind = (
  todo: Pick<Todo, 'workflow' | 'ticket' | 'project' | 'start'>,
): TodoStartKind => {
  if (todo.workflow) return 'project';

  if (todo.start?.chat) return 'chat';

  if (todo.ticket) return 'ticket';

  return todo.project || todo.start?.workflow ? 'project' : 'chat';
};

/** The first message of the chat Start makes from a to-do: its title, then its notes. */
export const todoMessage = (todo: Pick<Todo, 'title' | 'notes'>) =>
  [todo.title, todo.notes.trim()].filter(Boolean).join('\n\n');

/**
 * Why Start would be refused, from the to-do and the project folders of the instance it runs on,
 * or undefined. Without them, as for another instance's, the project waits for that instance to
 * say. Jira's rule, the model and the workflow need the instance itself, so only it applies them.
 */
export const todoStartRefusal = (
  todo: Pick<Todo, 'title' | 'notes' | 'completedAt' | 'workflow' | 'ticket' | 'project' | 'start'>,
  projects?: readonly string[],
) => {
  if (todo.completedAt) return 'Reopen this to-do before starting it.';

  const kind = todoStartKind(todo);

  if (projects && kind !== 'ticket' && todo.project && !projects.includes(todo.project))
    return "This to-do's project isn't a project here. Choose another project.";

  if (kind === 'chat' && todoMessage(todo).length > MAX_MESSAGE_LENGTH)
    return `A chat's first message holds up to ${MAX_MESSAGE_LENGTH} characters. Shorten the notes.`;

  return undefined;
};

/** A conversation as the dashboard or the server reads it, enough to tell where it stands. */
export type TodoConversation = Pick<Ticket, 'key'> &
  Parameters<typeof needsOwner>[0] &
  Partial<Pick<Ticket, 'archivedAt'>>;

/** Where a to-do's agent work stands, and the conversation that says so. */
export type TodoProgress =
  { state: 'not-started' } | { state: 'in-progress' | 'needs-you'; key: string };

/**
 * The linked instance a to-do's work is on, when it isn't this one: where Start last ran it, or
 * where its Board task is. Its progress reads that instance's conversations.
 */
export const todoWorkOn = (todo: Pick<Todo, 'started' | 'workflow' | 'workflowOn'>) =>
  todo.started ? todo.started.on : todo.workflow && todo.workflowOn;

/**
 * The conversations a to-do's work is in: the one Start last made, any made beside it at once on
 * another instance, and its Board task's run.
 */
export const todoConversationKeys = (todo: Pick<Todo, 'started' | 'otherStarts' | 'workflow'>) => [
  ...new Set([
    ...(todo.started ? [todo.started.key] : []),
    ...(todo.otherStarts ?? []).map(({ key }) => key),
    ...(todo.workflow ? [todo.workflow] : []),
  ]),
];

/**
 * Where a to-do's agent work stands, from the conversations of the instance it's on: it needs you
 * while one Start made waits on the owner, is in progress while one still works, and is otherwise
 * not started. Archived conversations and ones only linked by hand don't count.
 */
export const todoProgress = (
  todo: Pick<Todo, 'started' | 'otherStarts' | 'workflow'>,
  conversations: readonly TodoConversation[],
): TodoProgress => {
  const keys = new Set(todoConversationKeys(todo));

  const linked = conversations.filter((item) => keys.has(item.key) && !item.archivedAt);
  const waiting = linked.find(needsOwner);

  if (waiting) return { state: 'needs-you', key: waiting.key };

  const working = linked.find(isActiveTicket);

  return working ? { state: 'in-progress', key: working.key } : { state: 'not-started' };
};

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
