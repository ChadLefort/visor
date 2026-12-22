import { randomUUID } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';
import { MAX_LINKS } from '@visor/shared/todos/planning-links';
import { recentTodo } from '@visor/shared/todos/todo-list';
import type { TodoInput, TodoPage } from '@visor/shared/todos/todo-list';
import type {
  TodoDoneQuery,
  TodoEdit,
  TodoMove,
  TodoRevision,
} from '@visor/shared/todos/todo-requests';
import { sameWords } from '@visor/shared/todos/todo-start';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import { keysetPage } from '~/server/paging/keyset';
import { bury, changedAt } from '~/server/planning/tombstones';
import type { FeatureContext } from '~/server/runtime/feature-context';

import { changeCompletion } from './completion';
import {
  bumpRevision,
  keepStarts,
  ownedBy,
  OWNER_REQUIRED,
  parseTodo,
  publicTodo,
  requireTodo,
  stampOf,
  TodoListDoc,
} from './documents';
import type { StoredTodo, TodoList } from './documents';

type TodoActionOptions = FeatureContext & {
  owner?: OwnerPrincipal;
  now?: () => number;
};

const compareAscii = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const orderTodos = (doc: TodoList | undefined, list: StoredTodo[]) => {
  const position = new Map(doc?.order.map((id, index) => [id, index]));

  return list
    .sort(
      (a, b) =>
        (position.get(a.id) ?? Infinity) - (position.get(b.id) ?? Infinity) ||
        compareAscii(a.createdAt, b.createdAt),
    )
    .map(publicTodo);
};

const orderedTodos = (
  doc: TodoList | undefined,
  owner: OwnerPrincipal | undefined,
  kept: (todo: StoredTodo) => boolean = () => true,
) => orderTodos(doc, ownedBy(doc, owner).filter(kept));

export const dashboardTodos = (
  doc: TodoList | undefined,
  owner: OwnerPrincipal | undefined,
  now: number,
) => {
  const recent: StoredTodo[] = [];
  let doneTodos = 0;

  for (const todo of Object.values(doc?.todos ?? {})) {
    if (owner && todo.owner.id !== owner.id) continue;

    if (todo.completedAt) doneTodos += 1;

    if (recentTodo(todo, now)) recent.push(todo);
  }

  return { todos: orderTodos(doc, recent), doneTodos };
};

const doneKey = ({ completedAt, id }: StoredTodo) => ({ at: completedAt ?? '', key: id });

const readList = async (
  options: TodoActionOptions,
  owner: OwnerPrincipal | undefined,
  context: Context,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);
  const doc = await options.harness().snapshot(TodoListDoc, options.root().id, context);

  return { principal, doc };
};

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
  const { page, total, next } = keysetPage(done, doneKey, query);

  return { items: page.map(publicTodo), total, ...(next ? { next } : {}) };
};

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
  ownerWrote: boolean,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);

  // A tool's input is read as the route reads it, so no one stores text the app wouldn't.
  const parsed = parseTodo(input);

  return options.root().commit(async (tx) => {
    const doc = await tx.doc(TodoListDoc, options.root().id);
    const now = stampOf(options);

    const todo = {
      ...parsed,
      ...(ownerWrote ? { ownerWrote: true as const } : {}),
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
  ownerWrites: boolean,
) => {
  const { revision, ...fields } = input;

  return change(options, id, revision, owner, context, (todo, doc) => {
    // Text the owner wrote stays theirs; an agent's stays its own until the owner changes its words.
    const ownerWrote = sameWords(fields, todo) ? todo.ownerWrote : ownerWrites;

    const edited: StoredTodo = {
      ...fields,
      ...(ownerWrote ? { ownerWrote: true as const } : {}),
      id: todo.id,
      owner: { ...todo.owner },
      revision: todo.revision,
      ...(todo.completedAt ? { completedAt: todo.completedAt } : {}),
      ...(todo.workflow ? { workflow: todo.workflow } : {}),
      ...(todo.workflowOn ? { workflowOn: todo.workflowOn } : {}),
      ...(todo.series ? { series: todo.series } : {}),
      ...(todo.started ? { started: todo.started.map((start) => ({ ...start })) } : {}),
      ...(todo.asked ? { asked: [...todo.asked] } : {}),
      createdAt: todo.createdAt,
      updatedAt: todo.updatedAt,
    };

    bumpRevision(edited, stampOf(options));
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
    await keepStarts(tx, options.root().id, doc, todo);
    delete doc.todos[id];
    doc.order = doc.order.filter((item) => item !== id);
    await bury(tx, options.root().id, 'todos', id, changedAt(stampOf(options), todo.updatedAt));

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

  if (beforeId === id) throw new RequestError('invalid-request', 'Choose another todo.');

  return options.root().commit(async (tx) => {
    const doc = await tx.doc(TodoListDoc, options.root().id);

    requireTodo(Object.hasOwn(doc.todos, id) ? doc.todos[id] : undefined, principal);

    if (beforeId) {
      requireTodo(Object.hasOwn(doc.todos, beforeId) ? doc.todos[beforeId] : undefined, principal);
    }

    const order = orderedTodos(doc, principal)
      .map((todo) => todo.id)
      .filter((item) => item !== id);

    const mine = new Set([...order, id]);
    const others = doc.order.filter((item) => !mine.has(item));
    const at = beforeId ? order.indexOf(beforeId) : order.length;

    order.splice(at, 0, id);
    doc.order = [...order, ...others];

    return dashboardTodos(doc, principal, options.now?.() ?? Date.now()).todos;
  }, context);
};

export const linkTodoConversation = async (
  tx: Tx,
  root: ConversationId,
  id: string,
  owner: OwnerPrincipal,
  key: string,
  revision?: number,
) => {
  const { todos } = await tx.doc(TodoListDoc, root);
  const todo = requireTodo(Object.hasOwn(todos, id) ? todos[id] : undefined, owner, revision);
  const keys = todo.conversationKeys ?? [];

  if (keys.includes(key)) return;

  if (keys.length >= MAX_LINKS) {
    throw new RequestError(
      'invalid-request',
      `This todo already has ${MAX_LINKS} conversation links. Remove a link before adding another.`,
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
  createTodo: (
    input: TodoInput,
    owner?: OwnerPrincipal,
    context = options.context,
    ownerWrote = false,
  ) => createTodo(options, input, owner, context, ownerWrote),
  editTodo: (
    id: string,
    input: TodoEdit,
    owner?: OwnerPrincipal,
    context = options.context,
    ownerWrites = true,
  ) => editTodo(options, id, input, owner, context, ownerWrites),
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
});

export type TodoActions = ReturnType<typeof createTodoActions>;
