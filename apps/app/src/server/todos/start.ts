import type { Context } from '@earendil-works/chord/context';
import { WorkflowControlError } from '@visor/shared/responses';
import {
  type Todo,
  todoConversationKeys,
  todoMessage,
  todoProgress,
  type TodoStartKind,
  todoStartKind,
  todoStartRefusal,
} from '@visor/shared/todo-list';
import type { TodoStartInput } from '@visor/shared/todo-requests';
import type { AgentSettings, ModelChoice } from '@visor/shared/types';

import { ownerOf } from '@/server/auth/owner';
import type { OwnerPrincipal } from '@/server/auth/principal';
import type { ChatStarter } from '@/server/chats/actions';
import { projectFolders } from '@/server/chats/projects';
import { JiraIntakeError } from '@/server/jira/intake';
import { startJiraTicket } from '@/server/jira/runtime';
import { addLocalTask, type LocalTaskActions, type TaskStart } from '@/server/local-tasks/actions';
import { LocalTasksDoc } from '@/server/local-tasks/documents';
import type { FeatureContext } from '@/server/runtime/feature-context';
import { BoardDoc, ItemDoc, ticketId } from '@/server/workflow/documents';
import type { AdmissionLink } from '@/server/workflow/engine';

import { linkTodoConversation } from './actions';
import { bumpRevision, publicTodo, requireTodo, TodoListDoc } from './documents';

type TodoStartOptions = FeatureContext & {
  owner?: OwnerPrincipal;
  now?: () => number;
  /** The owner's own chat starter, which links each new chat with `link` as it's made. */
  startChat: (link: AdmissionLink) => ChatStarter;
  jira: Parameters<typeof startJiraTicket>[0];
  startLocalTask: LocalTaskActions['startLocalTask'];
  /** The agent settings for a chosen model, refused when it can't run here. */
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
};

type Press = {
  todo: Todo;
  owner: OwnerPrincipal;
  revision: number;
  context: Context;
  authorized: () => Promise<boolean>;
  start: TaskStart;
};

const OWNER_REQUIRED = 'Sign in to manage to-dos.';

const readTodo = async (
  options: TodoStartOptions,
  id: string,
  owner: OwnerPrincipal,
  context: Context,
  revision?: number,
) => {
  const doc = await options.harness().snapshot(TodoListDoc, options.root().id, context);
  const todos = doc?.todos ?? {};

  return publicTodo(requireTodo(Object.hasOwn(todos, id) ? todos[id] : undefined, owner, revision));
};

// The conversations with these keys that the board still has.
const conversationsOf = async (
  options: TodoStartOptions,
  keys: readonly string[],
  context: Context,
) => {
  const harness = options.harness();
  const board = await harness.snapshot(BoardDoc, options.root().id, context);

  const items = await Promise.all(
    keys.map(async (key) => {
      const id = ticketId(board, key);

      return id ? (await harness.snapshot(ItemDoc, id, context))?.item : undefined;
    }),
  );

  return items.flatMap((item) => (item ? [item] : []));
};

// The new conversation records the to-do in the commit that makes it, and only from the revision
// pressed, so a second press makes nothing.
const linkFrom =
  (options: TodoStartOptions, press: Press): AdmissionLink =>
  (tx, key) =>
    linkTodoConversation(tx, options.root().id, press.todo.id, press.owner, key, press.revision);

const startChat = async (options: TodoStartOptions, press: Press) => {
  const { todo, start } = press;

  const chat = await options.startChat(linkFrom(options, press))(
    {
      content: todoMessage(todo),
      mode: 'folder',
      ...(todo.project ? { folder: todo.project } : {}),
      ...(start.agent ? { agent: start.agent } : {}),
      ...(todo.ticket ? { links: { linkedTicket: { key: todo.ticket } } } : {}),
      planningSource: { kind: 'todo', id: todo.id },
    },
    press.owner,
  );

  return chat.key;
};

const startTicket = async (options: TodoStartOptions, key: string, press: Press) => {
  // A ticket already on the board answers its conversation, linked to the to-do from now on.
  if ((await conversationsOf(options, [key], press.context)).length) {
    await options
      .root()
      .commit(
        (tx) => linkTodoConversation(tx, options.root().id, press.todo.id, press.owner, key),
        press.context,
      );

    return key;
  }

  try {
    const ticket = await startJiraTicket(options.jira, key, {
      owner: press.owner,
      authorized: press.authorized,
      signal: press.context.abortSignal ?? new AbortController().signal,
      start: { ...press.start, link: linkFrom(options, press) },
    });

    return ticket.key;
  } catch (error) {
    if (error instanceof JiraIntakeError)
      throw new WorkflowControlError(
        error.status === 503 ? 'unavailable' : 'invalid-request',
        error.message,
      );

    throw error;
  }
};

// The Board task lands with the to-do's record of it, so a second press can't add another, and a
// press after a failed start starts the task already made.
const boardTask = (
  options: TodoStartOptions,
  { todo, owner, revision, context }: Pick<Press, 'todo' | 'owner' | 'revision' | 'context'>,
  planning: 'backlog' | 'ready',
) =>
  options.root().commit(async (tx) => {
    const { todos } = await tx.doc(TodoListDoc, options.root().id);
    const stored = requireTodo(Object.hasOwn(todos, todo.id) ? todos[todo.id] : undefined, owner);

    if (stored.revision !== revision || stored.workflow)
      throw new WorkflowControlError('stale', 'The to-do changed. Refresh before trying again.');

    const task = await addLocalTask(
      tx,
      options.root().id,
      {
        title: todo.title,
        body: todo.notes,
        planning,
        ...(todo.project && planning === 'ready' ? { repository: todo.project } : {}),
      },
      owner,
    );

    stored.workflow = task.id;
    bumpRevision(stored, new Date(options.now?.() ?? Date.now()).toISOString());

    return task.id;
  }, context);

const startProject = async (options: TodoStartOptions, press: Press) => {
  const id = press.todo.workflow ?? (await boardTask(options, press, 'ready'));
  const local = await options.harness().snapshot(LocalTasksDoc, options.root().id, press.context);
  const task = local?.tasks[id];

  if (!task)
    throw new WorkflowControlError(
      'invalid-request',
      "This to-do's Board task was deleted, so there's nothing to start.",
    );

  const run = await options.startLocalTask(
    id,
    { revision: task.revision },
    press.owner,
    press.context,
    press.start,
  );

  return run.key;
};

// Only the work this kind runs counts as going: its ticket's run, its Board task's, or for a chat,
// the conversations it links, since one Start made can't be told from one linked by hand.
const ownWork = (todo: Todo, kind: TodoStartKind) => {
  if (kind === 'ticket') return { ticket: todo.ticket };

  return kind === 'project'
    ? { workflow: todo.workflow }
    : { conversationKeys: todo.conversationKeys };
};

const startAs = (options: TodoStartOptions, kind: TodoStartKind, press: Press) => {
  if (kind === 'ticket' && press.todo.ticket) return startTicket(options, press.todo.ticket, press);

  return kind === 'project' ? startProject(options, press) : startChat(options, press);
};

// The older "Start as workflow": a Board task made from the to-do, which runs only once it's started
// on the Board.
const toBoard = async (
  options: TodoStartOptions,
  id: string,
  revision: number,
  owner: OwnerPrincipal,
  context: Context,
) => {
  const todo = await readTodo(options, id, owner, context, revision);

  if (todo.completedAt)
    throw new WorkflowControlError('stale', 'Reopen this to-do before starting a workflow.');

  if (todo.workflow)
    throw new WorkflowControlError('stale', 'This to-do already started a workflow.');

  const key = await boardTask(options, { todo, owner, revision, context }, 'backlog');

  return { todo: await readTodo(options, id, owner, context), key };
};

/**
 * One press of Start: the to-do's ticket, its project's staged work or a chat, whichever it calls
 * for. Work already going answers its conversation rather than starting more.
 */
const startTodo = async (
  options: TodoStartOptions,
  id: string,
  { revision, board }: TodoStartInput,
  owner: OwnerPrincipal | undefined,
  context: Context,
  authorized: () => Promise<boolean>,
) => {
  const principal = ownerOf(options, OWNER_REQUIRED, owner);

  if (board) return toBoard(options, id, revision, principal, context);

  const todo = await readTodo(options, id, principal, context, revision);
  const kind = todoStartKind(todo);
  const own = ownWork(todo, kind);

  const going = todoProgress(
    own,
    await conversationsOf(options, todoConversationKeys(own), context),
  );

  if (going.state !== 'not-started') return { todo, key: going.key };

  const refusal = todoStartRefusal(
    todo,
    await projectFolders(options.harness(), options.root(), context),
  );

  if (refusal) throw new WorkflowControlError('invalid-request', refusal);

  const { model, workflow } = todo.start ?? {};

  const key = await startAs(options, kind, {
    todo,
    owner: principal,
    revision,
    context,
    authorized,
    start: {
      ...(model ? { agent: await options.agentFor(model) } : {}),
      ...(workflow ? { workflow } : {}),
    },
  });

  return { todo: await readTodo(options, id, principal, context), key };
};

/** Who pressed Start: the session's owner, and its check again once Jira has been read. */
type Presser = { session: { owner?: OwnerPrincipal }; authorized: () => Promise<boolean> };

export const createTodoStart = (options: TodoStartOptions) => ({
  startTodo: (
    id: string,
    input: TodoStartInput,
    { session, authorized }: Presser = { session: {}, authorized: async () => true },
    context = options.context,
  ) => startTodo(options, id, input, session.owner, context, authorized),
});

export type TodoStartActions = ReturnType<typeof createTodoStart>;
