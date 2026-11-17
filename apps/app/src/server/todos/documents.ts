import { type ConversationId, defineDoc, type Tx } from '@earendil-works/pi-durable';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import {
  type Todo,
  type TodoInput,
  TodoInputSchema,
  TodoSchema,
  todoSeries,
} from '@visor/shared/todo-list';
import {
  TodoEditSchema,
  TodoMoveSchema,
  TodoRevisionSchema,
  TodoStartInputSchema,
} from '@visor/shared/todo-requests';
import { todoProgress } from '@visor/shared/todo-start';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { changedAt } from '@/server/planning/tombstones';

import { conversationsIn } from './conversations';

export type StoredTodo = Todo & { owner: OwnerPrincipal };

type TodoList = {
  todos: Record<string, StoredTodo>;
  order: string[];
  /** The runs Start made here for to-dos since deleted, by id, while a copy may bring one back. */
  gone?: Record<string, Pick<Todo, 'started'>>;
};

// As many deleted to-dos as keep what Start did for them before the earliest deleted whose runs
// have all finished make room. One with a run still going is kept past it.
const MAX_GONE = 200;

/**
 * Keeps the runs Start made here for a to-do being deleted, so they still answer for it when a
 * newer copy brings it back, and a press then doesn't start another beside one going.
 */
export const keepStarts = async (
  tx: Tx,
  root: ConversationId,
  doc: TodoList,
  { id, started }: StoredTodo,
) => {
  if (!started) return;

  const gone = Object.entries({ ...doc.gone, [id]: { started } });
  const over = gone.length - MAX_GONE;

  if (over <= 0) {
    doc.gone = Object.fromEntries(gone);

    return;
  }

  const older = gone.slice(0, -1);
  const keys = older.flatMap(([, kept]) => (kept.started ?? []).map(({ key }) => key));
  const rows = await conversationsIn(tx, root, keys);

  const finished = older
    .filter(([, kept]) => todoProgress(kept, rows).state === 'not-started')
    .slice(0, over)
    .map(([gid]) => gid);

  doc.gone = Object.fromEntries(gone.filter(([gid]) => !finished.includes(gid)));
};

// `durable.todos` is taken by a conversation's own todo list.
export const TodoListDoc = defineDoc<TodoList>({
  kind: 'durable.todo-list',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ todos: {}, order: [] }),
});

type StoredTodos = Record<string, StoredTodo>;

/** The series a schedule or link naming `id` follows: its to-do's, or `id` once that's gone. */
export const namedSeries = (todos: StoredTodos, id: string) => {
  const named = Object.hasOwn(todos, id) ? todos[id] : undefined;

  return named ? todoSeries(named) : id;
};

/**
 * What a schedule or link naming a to-do means now: that to-do while it's open, or else the open
 * occurrence of its series, found even once the occurrence it named is completed or deleted.
 */
export const todoLinks = (todos: StoredTodos) => {
  const open = new Map<string, StoredTodo>();

  for (const todo of Object.values(todos))
    if (!todo.completedAt && !open.has(todoSeries(todo))) open.set(todoSeries(todo), todo);

  return (id: string) => {
    const named = Object.hasOwn(todos, id) ? todos[id] : undefined;

    return named && !named.completedAt
      ? named
      : (open.get(named ? todoSeries(named) : id) ?? named);
  };
};

// Parsing makes nested values independent of a transaction's document proxies.
export const publicTodo = ({ owner: _owner, ...todo }: StoredTodo): Todo => TodoSchema.parse(todo);

const TODO_ERROR =
  'Provide a title (1 to 300 characters) and notes (up to 30000 characters). Dates must be ISO instants; repeat needs a due date and time zone. Links must be valid conversation keys or HTTP(S) URLs, a ticket a Jira key and a project a folder path.';

// Empty optional fields are the same as none sent, so an edit clears them; a start with nothing
// chosen is none, so a plain to-do stores and syncs the same as before.
const normalized = (todo: TodoInput): TodoInput => ({
  title: todo.title,
  notes: todo.notes.replace(/\r\n?/g, '\n'),
  ...(todo.dueAt === undefined ? {} : { dueAt: todo.dueAt }),
  ...(todo.timeZone === undefined ? {} : { timeZone: todo.timeZone }),
  ...(todo.repeat === undefined ? {} : { repeat: todo.repeat }),
  ...(todo.conversationKeys?.length ? { conversationKeys: todo.conversationKeys } : {}),
  ...(todo.urls?.length ? { urls: todo.urls } : {}),
  ...(todo.ticket ? { ticket: todo.ticket } : {}),
  ...(todo.project ? { project: todo.project } : {}),
  ...(todo.start && Object.keys(todo.start).length ? { start: todo.start } : {}),
});

export const parseTodo = (input: unknown) =>
  normalized(parseRequest(TodoInputSchema, input, TODO_ERROR));

export const parseTodoEdit = (input: unknown) => {
  const { revision, ...todo } = parseRequest(TodoEditSchema, input, TODO_ERROR);

  return { ...normalized(todo), revision };
};

export const parseTodoRevision = (input: unknown) =>
  parseRequest(TodoRevisionSchema, input, 'Provide the current to-do revision.');

// An older page sends only the revision, for a press that meant something else then.
export const parseTodoStart = (input: unknown) =>
  parseRequest(
    TodoStartInputSchema,
    input,
    'This page is older than Visor. Reload Visor, then press Start again.',
  );

export const parseTodoMove = (input: unknown) =>
  parseRequest(TodoMoveSchema, input, 'Name the to-do to move before, or null for the end.');

export const requireTodo = (
  todo: StoredTodo | undefined,
  owner: OwnerPrincipal,
  revision?: number,
) => {
  if (!todo || todo.owner.id !== owner.id) {
    throw new WorkflowControlError('invalid-request', 'To-do not found.');
  }

  if (revision !== undefined && todo.revision !== revision) {
    throw new WorkflowControlError('stale', 'The to-do changed. Refresh before trying again.');
  }

  return todo;
};

export const bumpRevision = (todo: StoredTodo, now: string) => {
  if (todo.revision >= Number.MAX_SAFE_INTEGER) {
    throw new WorkflowControlError('unavailable', 'The to-do revision limit has been reached.');
  }

  todo.revision++;
  todo.updatedAt = changedAt(now, todo.updatedAt);
};
