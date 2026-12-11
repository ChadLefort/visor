import { defineDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { parseRequest, RequestError } from '@visor/shared/responses';
import { TodoInputSchema, todoSeries } from '@visor/shared/todos/todo-list';
import type { Todo, TodoInput } from '@visor/shared/todos/todo-list';
import {
  TodoEditSchema,
  TodoMoveSchema,
  TodoRevisionSchema,
  TodoStartInputSchema,
} from '@visor/shared/todos/todo-requests';
import { todoProgress } from '@visor/shared/todos/todo-start';

import type { OwnerPrincipal } from '~/server/auth/principal';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { changedAt } from '~/server/planning/tombstones';

import { conversationsIn } from './conversations';

export type StoredTodo = Todo & { owner: OwnerPrincipal };

type OwnStarts = Pick<Todo, 'started' | 'asked'>;

export type TodoList = {
  todos: Record<string, StoredTodo>;
  order: string[];
  gone?: Record<string, OwnStarts>;
};

// As many deleted todos as keep what Start did for them before one whose runs have all finished
// makes room. Each delete past it checks only the few oldest, so the work stays small; ones still
// going move to the back, so the next delete checks others.
const MAX_GONE = 200;
const CHECKED = 5;

const finishedAmong = async (
  tx: Tx,
  root: ConversationId,
  oldest: readonly [string, Pick<Todo, 'started'>][],
) => {
  try {
    const keys = oldest.flatMap(([, kept]) => (kept.started ?? []).map(({ key }) => key));
    const rows = await conversationsIn(tx, root, keys);

    return oldest.find(([, kept]) => todoProgress(kept, rows).state === 'not-started')?.[0];
  } catch {
    return undefined;
  }
};

/**
 * Keeps what Start did here for a todo being deleted, so its runs still answer for it: to another
 * instance's look, and when a newer copy brings it back, and a press then doesn't start another
 * beside one going. A record whose run here may still be going is never dropped, and nothing here
 * fails the delete.
 */
export const keepStarts = async (
  tx: Tx,
  root: ConversationId,
  doc: TodoList,
  { id, started, asked }: StoredTodo,
) => {
  if (!started && !asked) return;

  const kept = { ...(started ? { started } : {}), ...(asked ? { asked } : {}) };
  const gone = Object.entries({ ...doc.gone, [id]: kept });

  if (gone.length <= MAX_GONE) {
    doc.gone = Object.fromEntries(gone);

    return;
  }

  const oldest = gone.slice(0, Math.min(CHECKED, gone.length - 1));
  const finished = await finishedAmong(tx, root, oldest);
  const rest = gone.slice(oldest.length);

  doc.gone = Object.fromEntries(
    finished
      ? gone.filter(([key]) => key !== finished)
      : [...rest.slice(0, -1), ...oldest, ...rest.slice(-1)],
  );
};

// `durable.todos` is taken by a conversation's own todo list.
export const TodoListDoc = defineDoc<TodoList>({
  kind: 'durable.todo-list',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ todos: {}, order: [] }),
});

type StoredTodos = Record<string, StoredTodo>;

export const namedSeries = (todos: StoredTodos, id: string) => {
  const named = Object.hasOwn(todos, id) ? todos[id] : undefined;

  return named ? todoSeries(named) : id;
};

export const todoLinks = (todos: StoredTodos) => {
  const open = new Map<string, StoredTodo>();

  for (const todo of Object.values(todos)) {
    if (!todo.completedAt && !open.has(todoSeries(todo))) open.set(todoSeries(todo), todo);
  }

  return (id: string) => {
    const named = Object.hasOwn(todos, id) ? todos[id] : undefined;

    return named && !named.completedAt
      ? named
      : (open.get(named ? todoSeries(named) : id) ?? named);
  };
};

export const OWNER_REQUIRED = 'Sign in to manage todos.';

export const stampOf = ({ now }: { now?: () => number }) =>
  new Date(now?.() ?? Date.now()).toISOString();

export const ownedBy = (doc: TodoList | undefined, owner: OwnerPrincipal | undefined) =>
  Object.values(doc?.todos ?? {}).filter((todo) => !owner || todo.owner.id === owner.id);

const copyRepeat = (repeat: NonNullable<Todo['repeat']>): NonNullable<Todo['repeat']> => {
  if (repeat.kind === 'weekly') {
    return { kind: 'weekly', days: [...repeat.days], times: [...repeat.times] };
  }

  if (repeat.kind === 'monthly') {
    return { kind: 'monthly', day: repeat.day, times: [...repeat.times] };
  }

  if (repeat.kind === 'once') {
    return { kind: 'once', at: repeat.at };
  }

  return { kind: 'interval', every: repeat.every, unit: repeat.unit };
};

const copyStart = (start: NonNullable<Todo['start']>): NonNullable<Todo['start']> => ({
  ...(start.chat === undefined ? {} : { chat: start.chat }),
  ...(start.workflow === undefined ? {} : { workflow: start.workflow }),
  ...(start.model === undefined
    ? {}
    : {
        model: {
          provider: start.model.provider,
          modelId: start.model.modelId,
          ...(start.model.thinkingLevel === undefined
            ? {}
            : { thinkingLevel: start.model.thinkingLevel }),
        },
      }),
  ...(start.instance === undefined ? {} : { instance: start.instance }),
});

export const publicTodo = ({
  id,
  revision,
  title,
  notes,
  dueAt,
  timeZone,
  repeat,
  conversationKeys,
  urls,
  ticket,
  project,
  start,
  completedAt,
  workflow,
  workflowOn,
  started,
  asked,
  ownerWrote,
  series,
  createdAt,
  updatedAt,
}: StoredTodo): Todo => ({
  id,
  revision,
  title,
  notes,
  ...(dueAt === undefined ? {} : { dueAt }),
  ...(timeZone === undefined ? {} : { timeZone }),
  ...(repeat === undefined ? {} : { repeat: copyRepeat(repeat) }),
  ...(conversationKeys === undefined ? {} : { conversationKeys: [...conversationKeys] }),
  ...(urls === undefined ? {} : { urls: [...urls] }),
  ...(ticket === undefined ? {} : { ticket }),
  ...(project === undefined ? {} : { project }),
  ...(start === undefined ? {} : { start: copyStart(start) }),
  ...(completedAt === undefined ? {} : { completedAt }),
  ...(workflow === undefined ? {} : { workflow }),
  ...(workflowOn === undefined ? {} : { workflowOn }),
  ...(started === undefined
    ? {}
    : {
        started: started.map(({ key, at, attempt }) => ({
          key,
          at,
          ...(attempt === undefined ? {} : { attempt }),
        })),
      }),
  ...(asked === undefined ? {} : { asked: [...asked] }),
  ...(ownerWrote === undefined ? {} : { ownerWrote }),
  ...(series === undefined ? {} : { series }),
  createdAt,
  updatedAt,
});

const TODO_ERROR =
  'Provide a title (1 to 300 characters) and notes (up to 30000 characters). Dates must be ISO instants; repeat needs a due date and time zone. Links must be valid conversation keys or HTTP(S) URLs, a ticket a Jira key and a project a directory path.';

// Empty optional fields are the same as none sent, so an edit clears them; a start with nothing
// chosen is none, so a plain todo stores and syncs the same as before.
const normalized = (todo: TodoInput): TodoInput => ({
  title: todo.title,
  notes: todo.notes.replaceAll(/\r\n?/g, '\n'),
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
  parseRequest(TodoRevisionSchema, input, 'Provide the current todo revision.');

// An older page sends only the revision, for a press that meant something else then.
export const parseTodoStart = (input: unknown) =>
  parseRequest(
    TodoStartInputSchema,
    input,
    'This page is older than Visor. Reload Visor, then press Start again.',
  );

export const parseTodoMove = (input: unknown) =>
  parseRequest(TodoMoveSchema, input, 'Name the todo to move before, or null for the end.');

export const requireTodo = (
  todo: StoredTodo | undefined,
  owner: OwnerPrincipal,
  revision?: number,
) => {
  if (!todo || todo.owner.id !== owner.id) {
    throw new RequestError('invalid-request', 'Todo not found.');
  }

  if (revision !== undefined && todo.revision !== revision) {
    throw new RequestError('stale', 'The todo changed. Refresh before trying again.');
  }

  return todo;
};

export const bumpRevision = (todo: StoredTodo, now: string) => {
  if (todo.revision >= Number.MAX_SAFE_INTEGER) {
    throw new RequestError('unavailable', 'The todo revision limit has been reached.');
  }

  todo.revision++;
  todo.updatedAt = changedAt(now, todo.updatedAt);
};
