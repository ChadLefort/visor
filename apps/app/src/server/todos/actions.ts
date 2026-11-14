import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { MAX_LINKS } from '@visor/shared/links';
import { WorkflowControlError } from '@visor/shared/responses';
import {
  recentTodo,
  type TodoDoneQuery,
  type TodoEdit,
  type TodoInput,
  type TodoMove,
  type TodoPage,
  type TodoRevision,
} from '@visor/shared/todo-list';

import { ownerOf } from '@/server/auth/owner';
import type { OwnerPrincipal } from '@/server/auth/principal';
import { addLocalTask } from '@/server/local-tasks/actions';
import { bury, changedAt } from '@/server/planning/tombstones';
import type { FeatureContext } from '@/server/runtime/feature-context';

import { changeCompletion } from './completion';
import { bumpRevision, publicTodo, requireTodo, type StoredTodo, TodoListDoc } from './documents';

type TodoActionOptions = FeatureContext & {
  owner?: OwnerPrincipal;
  now?: () => number;
};

const OWNER_REQUIRED = 'Sign in to manage to-dos.';

const timestamp = (options: TodoActionOptions) =>
  new Date(options.now?.() ?? Date.now()).toISOString();

type TodoList = { todos: Record<string, StoredTodo>; order: string[] };

const ownedBy = (doc: TodoList | undefined, owner: OwnerPrincipal | undefined) =>
  Object.values(doc?.todos ?? {}).filter((todo) => !owner || todo.owner.id === owner.id);

// Listed in the owner's order; anything the order lost goes last, oldest first. The dashboard of
// an instance without a signed-in owner lists everyone's. Only the ones `kept` are copied out.
export const orderedTodos = (
  doc: TodoList | undefined,
  owner: OwnerPrincipal | undefined,
  kept: (todo: StoredTodo) => boolean = () => true,
) => {
  const position = new Map(doc?.order.map((id, index) => [id, index]));

  return ownedBy(doc, owner)
    .filter(kept)
    .toSorted(
      (a, b) =>
        (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity) ||
        a.createdAt.localeCompare(b.createdAt),
    )
    .map(publicTodo);
};

/**
 * The to-dos the dashboard carries: open ones in the owner's order, and ones completed in the last
 * week, with a count of every completed one. Older ones are read a page at a time.
 */
export const dashboardTodos = (
  doc: TodoList | undefined,
  owner: OwnerPrincipal | undefined,
  now: number,
) => ({
  todos: orderedTodos(doc, owner, (todo) => recentTodo(todo, now)),
  doneTodos: ownedBy(doc, owner).filter((todo) => todo.completedAt).length,
});

// One plain code-unit order for sorting and the cursor: the latest completed first, then by id.
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Done = Pick<StoredTodo, 'id' | 'completedAt'>;

const latestDone = (a: Done, b: Done) =>
  compare(b.completedAt ?? '', a.completedAt ?? '') || compare(a.id, b.id);

const cursorOf = ({ completedAt, id }: Done) => `${completedAt ?? ''} ${id}`;

const afterCursor = (cursor: string) => {
  const space = cursor.includes(' ') ? cursor.indexOf(' ') : cursor.length;
  const last = { completedAt: cursor.slice(0, space), id: cursor.slice(space + 1) };

  return (todo: Done) => latestDone(todo, last) > 0;
};

/** A page of completed to-dos after the cursor a previous page gave, and the next one's cursor. */
export const donePage = <T extends Done>(done: readonly T[], { cursor, limit }: TodoDoneQuery) => {
  const sorted = done.toSorted(latestDone);
  const start = cursor ? sorted.findIndex(afterCursor(cursor)) : 0;
  const page = start < 0 ? [] : sorted.slice(start, start + limit);
  const last = page.at(-1);

  return {
    page,
    total: sorted.length,
    next: start >= 0 && start + limit < sorted.length && last ? cursorOf(last) : undefined,
  };
};

const readList = async (
  options: TodoActionOptions,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const doc = await options.harness().snapshot(TodoListDoc, options.root().id, context);

  return { principal, doc };
};

// The open to-dos, in the owner's order; completed ones come from `listDoneTodos`.
const listTodos = async (
  options: TodoActionOptions,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const { principal, doc } = await readList(options, owner, context);

  return orderedTodos(doc, principal, (todo) => !todo.completedAt);
};

const listDoneTodos = async (
  options: TodoActionOptions,
  query: TodoDoneQuery,
  owner: OwnerPrincipal | undefined,
  context: Context,
): Promise<TodoPage> => {
  const { principal, doc } = await readList(options, owner, context);
  const done = ownedBy(doc, principal).filter((todo) => todo.completedAt);
  const { page, total, next } = donePage(done, query);

  return { items: page.map(publicTodo), total, ...(next ? { next } : {}) };
};

// Any of the owner's to-dos by id, open or completed; one left out was deleted.
const findTodos = async (
  options: TodoActionOptions,
  ids: readonly string[],
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const { principal, doc } = await readList(options, owner, context);
  const named = new Set(ids);

  return {
    items: ownedBy(doc, principal)
      .filter((todo) => named.has(todo.id))
      .map(publicTodo),
  };
};

const createTodo = async (
  options: TodoActionOptions,
  input: TodoInput,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);

  return options.root().commit(async (tx) => {
    const doc = await tx.doc(TodoListDoc, options.root().id);
    const now = timestamp(options);

    const todo = {
      ...input,
      id: `todo-${randomUUID()}`,
      revision: 0,
      owner: { ...principal },
      createdAt: now,
      updatedAt: now,
    };

    doc.todos[todo.id] = todo;
    doc.order.push(todo.id);

    return publicTodo(todo);
  }, context);
};

// Changes one to-do inside a commit that checked who owns it and which revision was seen.
const change = async <T>(
  options: TodoActionOptions,
  id: string,
  revision: number,
  owner: OwnerPrincipal | undefined,
  context: Context,
  apply: (
    todo: StoredTodo,
    doc: { todos: Record<string, StoredTodo>; order: string[] },
    tx: Tx,
  ) => T | Promise<T>,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);

  return options.root().commit(async (tx) => {
    const doc = await tx.doc(TodoListDoc, options.root().id);

    const todo = requireTodo(
      Object.hasOwn(doc.todos, id) ? doc.todos[id] : undefined,
      principal,
      revision,
    );

    context.abortSignal?.throwIfAborted();

    return apply(todo, doc, tx);
  }, context);
};

const editTodo = (
  options: TodoActionOptions,
  id: string,
  input: TodoEdit,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const { revision, ...fields } = input;

  return change(options, id, revision, owner, context, (todo, doc) => {
    const edited: StoredTodo = {
      ...fields,
      id: todo.id,
      owner: { ...todo.owner },
      revision: todo.revision,
      ...(todo.completedAt ? { completedAt: todo.completedAt } : {}),
      ...(todo.workflow ? { workflow: todo.workflow } : {}),
      ...(todo.workflowOn ? { workflowOn: todo.workflowOn } : {}),
      ...(todo.series ? { series: todo.series } : {}),
      createdAt: todo.createdAt,
      updatedAt: todo.updatedAt,
    };

    bumpRevision(edited, timestamp(options));
    doc.todos[id] = edited;

    return publicTodo(edited);
  });
};

const setCompleted = (
  options: TodoActionOptions,
  id: string,
  input: TodoRevision,
  completed: boolean,
  owner: OwnerPrincipal | undefined,
  context: Context,
) =>
  change(options, id, input.revision, owner, context, async (todo, doc, tx) => {
    await changeCompletion(
      { tx, root: options.root().id, doc },
      todo,
      completed,
      new Date(options.now?.() ?? Date.now()),
    );

    return publicTodo(todo);
  });

const deleteTodo = (
  options: TodoActionOptions,
  id: string,
  input: TodoRevision,
  owner: OwnerPrincipal | undefined,
  context: Context,
) =>
  change(options, id, input.revision, owner, context, async (todo, doc, tx) => {
    delete doc.todos[id];
    doc.order = doc.order.filter((item) => item !== id);
    await bury(tx, options.root().id, 'todos', id, changedAt(timestamp(options), todo.updatedAt));

    return { deleted: true };
  });

const moveTodo = async (
  options: TodoActionOptions,
  id: string,
  input: TodoMove,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const { beforeId } = input;

  if (beforeId === id) throw new WorkflowControlError('invalid-request', 'Choose another to-do.');

  return options.root().commit(async (tx) => {
    const doc = await tx.doc(TodoListDoc, options.root().id);

    requireTodo(Object.hasOwn(doc.todos, id) ? doc.todos[id] : undefined, principal);

    if (beforeId) {
      requireTodo(Object.hasOwn(doc.todos, beforeId) ? doc.todos[beforeId] : undefined, principal);
    }

    // Starts from the listed order, so to-dos the stored order lost keep their place.
    const order = orderedTodos(doc, principal)
      .map((todo) => todo.id)
      .filter((item) => item !== id);

    const mine = new Set([...order, id]);
    const others = doc.order.filter((item) => !mine.has(item));
    const at = beforeId ? order.indexOf(beforeId) : order.length;

    order.splice(at, 0, id);
    doc.order = [...order, ...others];

    // Answered as the dashboard lists them, so the page can show the order at once.
    return dashboardTodos(doc, principal, options.now?.() ?? Date.now()).todos;
  }, context);
};

const requireStartable = (todo: StoredTodo) => {
  if (todo.completedAt)
    throw new WorkflowControlError('stale', 'Reopen this to-do before starting a workflow.');

  if (todo.workflow)
    throw new WorkflowControlError('stale', 'This to-do already started a workflow.');
};

// Hands the to-do to the Board as a local task: the explicit way to run the staged workflow.
const startTodoWorkflow = async (
  options: TodoActionOptions,
  id: string,
  input: TodoRevision,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const { revision } = input;

  // The card and the to-do's record of it land together, so a second press can't add another.
  return change(options, id, revision, principal, context, async (todo, _doc, tx) => {
    requireStartable(todo);

    const task = await addLocalTask(
      tx,
      options.root().id,
      { title: todo.title, body: todo.notes, planning: 'backlog' },
      principal,
    );

    todo.workflow = task.id;
    bumpRevision(todo, timestamp(options));

    return { todo: publicTodo(todo), task };
  });
};

/** Links a chat to a to-do inside a commit that may change other documents too. */
export const linkTodoConversation = async (
  tx: Tx,
  root: ConversationId,
  id: string,
  owner: OwnerPrincipal,
  key: string,
) => {
  const { todos } = await tx.doc(TodoListDoc, root);
  const todo = requireTodo(Object.hasOwn(todos, id) ? todos[id] : undefined, owner);
  const keys = todo.conversationKeys ?? [];

  if (keys.includes(key)) return;

  if (keys.length >= MAX_LINKS) {
    throw new WorkflowControlError(
      'invalid-request',
      `This to-do already has ${MAX_LINKS} conversation links. Remove a link before adding another.`,
    );
  }

  bumpRevision(todo, new Date().toISOString());
  todo.conversationKeys = [...keys, key];
};

export const createTodoActions = (options: TodoActionOptions) => ({
  listTodos: (owner?: OwnerPrincipal, context = options.context) =>
    listTodos(options, owner, context),
  listDoneTodos: (query: TodoDoneQuery, owner?: OwnerPrincipal, context = options.context) =>
    listDoneTodos(options, query, owner, context),
  findTodos: (ids: readonly string[], owner?: OwnerPrincipal, context = options.context) =>
    findTodos(options, ids, owner, context),
  createTodo: (input: TodoInput, owner?: OwnerPrincipal, context = options.context) =>
    createTodo(options, input, owner, context),
  editTodo: (id: string, input: TodoEdit, owner?: OwnerPrincipal, context = options.context) =>
    editTodo(options, id, input, owner, context),
  deleteTodo: (
    id: string,
    input: TodoRevision,
    owner?: OwnerPrincipal,
    context = options.context,
  ) => deleteTodo(options, id, input, owner, context),
  completeTodo: (
    id: string,
    input: TodoRevision,
    owner?: OwnerPrincipal,
    context = options.context,
  ) => setCompleted(options, id, input, true, owner, context),
  reopenTodo: (
    id: string,
    input: TodoRevision,
    owner?: OwnerPrincipal,
    context = options.context,
  ) => setCompleted(options, id, input, false, owner, context),
  moveTodo: (id: string, input: TodoMove, owner?: OwnerPrincipal, context = options.context) =>
    moveTodo(options, id, input, owner, context),
  startTodoWorkflow: (
    id: string,
    input: TodoRevision,
    owner?: OwnerPrincipal,
    context = options.context,
  ) => startTodoWorkflow(options, id, input, owner, context),
});

export type TodoActions = ReturnType<typeof createTodoActions>;
