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

// What the text says, whatever its spacing: every run of spaces, tabs and line breaks reads as one.
const words = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Whether a to-do's title and notes say the same as another's, as the owner would read them. */
export const sameWords = (a: Pick<Todo, 'title' | 'notes'>, b: Pick<Todo, 'title' | 'notes'>) =>
  words(a.title) === words(b.title) && words(a.notes) === words(b.notes);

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
 * Where a to-do's agent work stands on any linked instance: here, or `on` the one it's going on.
 * An instance that doesn't answer leaves it unknown there rather than not started.
 */
export type TodoWork =
  | { state: 'not-started' }
  | { state: 'in-progress' | 'needs-you'; key: string; on?: string }
  | { state: 'unknown'; on: string };

/** The linked instance a to-do's Board task is on, when it isn't this one. */
export const todoWorkOn = (todo: Pick<Todo, 'workflow' | 'workflowOn'>) =>
  todo.workflow ? todo.workflowOn : undefined;

/** The conversations a to-do's work is in here: the runs Start made, and its Board task's run. */
export const todoConversationKeys = (todo: Pick<Todo, 'started' | 'workflow'>) => [
  ...new Set([
    ...(todo.started ?? []).map(({ key }) => key),
    ...(todo.workflow ? [todo.workflow] : []),
  ]),
];

/**
 * Where a to-do's agent work stands on this instance, from its conversations: it needs you
 * while one Start made waits on the owner, is in progress while one still works, and is otherwise
 * not started. Archived conversations and ones only linked by hand don't count.
 */
export const todoProgress = (
  todo: Pick<Todo, 'started' | 'workflow'>,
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
