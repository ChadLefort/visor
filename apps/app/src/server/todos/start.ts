import type { Context } from '@earendil-works/chord/context';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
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
import { workflowChoices } from '@visor/shared/workflow-config';

import { readArchiveMarks } from '@/server/archive/archive';
import { ownerOf } from '@/server/auth/owner';
import type { OwnerPrincipal } from '@/server/auth/principal';
import type { ChatStarter } from '@/server/chats/actions';
import { projectFolders } from '@/server/chats/projects';
import { checkoutOf } from '@/server/chats/repository-identity';
import { JiraIntakeError } from '@/server/jira/intake';
import { startJiraTicket } from '@/server/jira/runtime';
import { addLocalTask, type LocalTaskActions, type TaskStart } from '@/server/local-tasks/actions';
import { LocalTasksDoc } from '@/server/local-tasks/documents';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { ReadSettings } from '@/server/settings/repository';
import { BoardDoc, ItemDoc, ticketId } from '@/server/workflow/documents';
import type { AdmissionLink } from '@/server/workflow/engine';

import { linkTodoConversation } from './actions';
import { bumpRevision, publicTodo, requireTodo, TodoListDoc } from './documents';
import { createTodoPeer, progressElsewhere, startElsewhere, type TodoPeers } from './peer-start';

type TodoStartOptions = FeatureContext & {
  owner?: OwnerPrincipal;
  now?: () => number;
  readSettings: ReadSettings;
  /**
   * The owner's chat starter, linking each new chat with `link` as it's made. `literal` sends text
   * the owner didn't write word for word; `peer` starts it as another instance asked for it.
   */
  startChat: (
    link: AdmissionLink,
    how: { literal: boolean; peer: boolean },
  ) => (input: Parameters<ChatStarter>[0], owner: OwnerPrincipal) => Promise<{ key: string }>;
  jira: Parameters<typeof startJiraTicket>[0];
  startLocalTask: LocalTaskActions['startLocalTask'];
  /** The agent settings for a chosen model, refused when it can't run here. */
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
  /** The other linked instances, for work that runs on one of them. */
  peers?: TodoPeers;
};

/** One press of Start as this instance runs it: who pressed, from which revision, and how. */
type Run = {
  owner: OwnerPrincipal;
  revision: number;
  context: Context;
  authorized: () => Promise<boolean>;
  attempt?: string;
  /** Another linked instance asked for it, so it runs as that instance's runs do. */
  peer?: true;
};

type Press = Run & { todo: Todo; start: TaskStart };

const OWNER_REQUIRED = 'Sign in to manage to-dos.';

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

const stamp = (options: TodoStartOptions) => new Date(options.now?.() ?? Date.now()).toISOString();

const storedTodo = async (options: TodoStartOptions, tx: Tx, id: string, owner: OwnerPrincipal) => {
  const { todos } = await tx.doc(TodoListDoc, options.root().id);

  return requireTodo(Object.hasOwn(todos, id) ? todos[id] : undefined, owner);
};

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

// The conversations with these keys that the board still has, each marked archived while it is,
// read inside a commit and used there.
const conversationsIn = async (tx: Tx, root: ConversationId, keys: readonly string[]) => {
  const board = await tx.doc(BoardDoc, root);
  const archived = await readArchiveMarks(tx, root);

  const items = await Promise.all(
    keys.map(async (key) => {
      const id = ticketId(board, key);

      return id ? (await tx.doc(ItemDoc, id)).item : undefined;
    }),
  );

  return items.flatMap((item) =>
    item
      ? [{ ...item, ...(archived[item.key] ? { archivedAt: archived[item.key]?.at } : {}) }]
      : [],
  );
};

/** How the work Start made here stands, from this instance's own conversations. */
const progressHere = (options: TodoStartOptions, todo: Todo, context: Context) =>
  options
    .harness()
    .commit(
      async (tx) =>
        todoProgress(
          todo,
          await conversationsIn(tx, options.root().id, todoConversationKeys(todo)),
        ),
      context,
    );

// Whether a conversation runs under this key here.
const onBoard = (options: TodoStartOptions, key: string, context: Context) =>
  options
    .harness()
    .commit(
      async (tx) => (await conversationsIn(tx, options.root().id, [key])).length > 0,
      context,
    );

const startedAs = (
  options: TodoStartOptions,
  press: Pick<Press, 'attempt'>,
  key: string,
): NonNullable<Todo['started']> => ({
  key,
  at: stamp(options),
  ...(press.attempt ? { attempt: press.attempt } : {}),
});

// What Start made records itself on the to-do, so a press again answers it while it goes.
const recordStart = async (tx: Tx, options: TodoStartOptions, press: Press, key: string) => {
  const todo = await storedTodo(options, tx, press.todo.id, press.owner);

  todo.started = startedAs(options, press, key);
  bumpRevision(todo, stamp(options));
};

// The new conversation records the to-do in the commit that makes it, and only from the revision
// pressed, so a second press makes nothing.
const linkFrom =
  (options: TodoStartOptions, press: Press): AdmissionLink =>
  async (tx, key) => {
    await linkTodoConversation(
      tx,
      options.root().id,
      press.todo.id,
      press.owner,
      key,
      press.revision,
    );
    await recordStart(tx, options, press, key);
  };

const startChat = async (options: TodoStartOptions, press: Press) => {
  const { todo, start } = press;

  const how = { literal: Boolean(press.peer || !todo.ownerWrote), peer: Boolean(press.peer) };

  const chat = await options.startChat(linkFrom(options, press), how)(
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
  if (await onBoard(options, key, press.context)) {
    await options.root().commit(async (tx) => {
      await linkTodoConversation(tx, options.root().id, press.todo.id, press.owner, key);
      await recordStart(tx, options, press, key);
    }, press.context);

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
// press after a failed start starts the task already made. The older "Start as workflow" makes one
// for the backlog, which runs only from the Board.
const boardTask = (
  options: TodoStartOptions,
  press: Pick<Press, 'todo' | 'owner' | 'revision' | 'context' | 'attempt'>,
  planning: 'backlog' | 'ready',
) =>
  options.root().commit(async (tx) => {
    const { todo, owner } = press;
    const stored = await storedTodo(options, tx, todo.id, owner);

    if (stored.revision !== press.revision || stored.workflow)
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

    if (planning === 'ready') stored.started = startedAs(options, press, task.id);

    bumpRevision(stored, stamp(options));

    return task.id;
  }, press.context);

const startProject = async (options: TodoStartOptions, press: Press) => {
  const id = press.todo.workflow ?? (await boardTask(options, press, 'ready'));
  const local = await options.harness().snapshot(LocalTasksDoc, options.root().id, press.context);
  const task = local?.tasks[id];

  if (!task) throw invalid("This to-do's Board task was deleted. Press Start again.");

  const run = await options.startLocalTask(
    id,
    { revision: task.revision },
    press.owner,
    press.context,
    press.start,
  );

  if (press.todo.workflow && press.todo.started?.key !== run.key)
    await options.root().commit((tx) => recordStart(tx, options, press, run.key), press.context);

  return run.key;
};

const startAs = (options: TodoStartOptions, kind: TodoStartKind, press: Press) => {
  if (kind === 'ticket' && press.todo.ticket) return startTicket(options, press.todo.ticket, press);

  return kind === 'project' ? startProject(options, press) : startChat(options, press);
};

// The model and workflow chosen for it, each refused when this instance can't run it.
const chosenStart = async (options: TodoStartOptions, todo: Todo): Promise<TaskStart> => {
  const { model, workflow } = todo.start ?? {};
  const choices = workflowChoices(await options.readSettings());

  if (workflow && todoStartKind(todo) !== 'chat' && !choices.some(({ id }) => id === workflow))
    throw invalid("This to-do's workflow isn't on this instance. Choose another workflow.");

  return {
    ...(model ? { agent: await options.agentFor(model) } : {}),
    ...(workflow ? { workflow } : {}),
  };
};

// A Board task deleted since Start made it leaves the to-do to start again by its links.
const withoutDeletedTask = async (options: TodoStartOptions, todo: Todo, run: Run) => {
  if (!todo.workflow || todo.workflowOn) return { todo, run };

  const local = await options.harness().snapshot(LocalTasksDoc, options.root().id, run.context);

  if (local?.tasks[todo.workflow]) return { todo, run };

  await options.root().commit(async (tx) => {
    const stored = await storedTodo(options, tx, todo.id, run.owner);

    if (stored.revision !== run.revision)
      throw new WorkflowControlError('stale', 'The to-do changed. Refresh before trying again.');

    if (stored.started?.key === stored.workflow) delete stored.started;

    delete stored.workflow;
    bumpRevision(stored, stamp(options));
  }, run.context);

  const fresh = await readTodo(options, todo.id, run.owner, run.context);

  return { todo: fresh, run: { ...run, revision: fresh.revision } };
};

/** Starts the to-do on this instance, by its own rules: its projects, Jira, models and workflows. */
const startHere = async (options: TodoStartOptions, pressed: Todo, pressedRun: Run) => {
  const { todo, run } = await withoutDeletedTask(options, pressed, pressedRun);

  // Only an instance asked by another reaches here with its Board task elsewhere.
  if (todo.workflowOn)
    throw invalid("This to-do's Board task is on another linked instance. Start it there.");

  const folders = await projectFolders(options.harness(), options.root(), run.context);
  const refusal = todoStartRefusal(todo, folders);

  if (refusal) throw invalid(refusal);

  const chosen = await chosenStart(options, todo);
  const press = { ...run, todo, start: run.peer ? { ...chosen, peer: true as const } : chosen };
  const key = await startAs(options, todoStartKind(todo), press);

  return { todo: await readTodo(options, todo.id, run.owner, run.context), key };
};

const toBoard = async (options: TodoStartOptions, id: string, run: Run) => {
  const todo = await readTodo(options, id, run.owner, run.context, run.revision);

  if (todo.completedAt)
    throw new WorkflowControlError('stale', 'Reopen this to-do before starting a workflow.');

  if (todo.workflow)
    throw new WorkflowControlError('stale', 'This to-do already started a workflow.');

  const going =
    (await progressElsewhere(options.peers, todo)) ??
    (await progressHere(options, todo, run.context));

  if (going.state !== 'not-started')
    throw new WorkflowControlError('stale', "This to-do's work is already going. Open it there.");

  const key = await boardTask(options, { ...run, todo }, 'backlog');

  return { todo: await readTodo(options, id, run.owner, run.context), key };
};

/**
 * One press of Start: the to-do's ticket, its project's staged work or a chat, whichever it calls
 * for, here or on the linked instance chosen. Work already going answers its conversation, where
 * it runs, rather than starting more.
 */
const startTodo = async (
  options: TodoStartOptions,
  id: string,
  { revision, action }: TodoStartInput,
  run: Omit<Run, 'revision'>,
) => {
  if (action === 'board') return toBoard(options, id, { ...run, revision });

  const todo = await readTodo(options, id, run.owner, run.context, revision);
  // Work going here answers first, whichever instance is chosen now, so nothing runs twice.
  const going = await progressHere(options, todo, run.context);

  if (going.state !== 'not-started') return { todo, key: going.key };

  const elsewhere = await startElsewhere(options.peers, todo);

  if (elsewhere) return { todo, ...elsewhere };

  return startHere(options, todo, { ...run, revision });
};

// A session that ends partway answers as signed out, whatever else went wrong, as Jira's Start does.
const signedOutWins = async <T>(authorized: () => Promise<boolean>, start: () => Promise<T>) => {
  try {
    return await start();
  } catch (error) {
    if (!(await authorized().catch(() => false)))
      throw new RequestError('authentication-required', OWNER_REQUIRED);

    throw error;
  }
};

/** Who pressed Start: the session's owner, and its check again once Jira has been read. */
type Presser = { session: { owner?: OwnerPrincipal }; authorized: () => Promise<boolean> };

export const createTodoStart = (options: TodoStartOptions) => ({
  startTodo: (
    id: string,
    input: TodoStartInput,
    { session, authorized }: Presser = { session: {}, authorized: async () => true },
    context = options.context,
  ) =>
    signedOutWins(authorized, () =>
      startTodo(options, id, input, {
        owner: ownerOf(options, OWNER_REQUIRED, session.owner),
        context,
        authorized,
      }),
    ),
  /** How a to-do's work stands, on whichever instance it runs. */
  todoProgress: async (id: string, owner?: OwnerPrincipal, context = options.context) => {
    const todo = await readTodo(options, id, ownerOf(options, OWNER_REQUIRED, owner), context);

    return (
      (await progressElsewhere(options.peers, todo)) ?? (await progressHere(options, todo, context))
    );
  },
  /** Another linked instance's ask about a to-do both hold, refused when it isn't a member. */
  fromPeer: createTodoPeer({
    caller: (headers) => options.peers?.caller(headers),
    hasOwner: Boolean(options.owner),
    read: async (id) => {
      const owner = options.owner;
      const doc = await options.harness().snapshot(TodoListDoc, options.root().id, options.context);
      const todo = Object.hasOwn(doc?.todos ?? {}, id) ? doc?.todos[id] : undefined;

      return todo && owner && todo.owner.id === owner.id ? publicTodo(todo) : undefined;
    },
    progress: (todo) => progressHere(options, todo, options.context),
    projectFor: async (repository) =>
      checkoutOf(
        await projectFolders(options.harness(), options.root(), options.context),
        repository,
      ),
    startHere: (todo, attempt) => {
      const owner = ownerOf(options, 'This instance has no owner signed in to start work for.');

      return startHere(options, todo, {
        owner,
        revision: todo.revision,
        context: options.context,
        // No session to lose: the owner pressed Start on the instance that asked.
        authorized: async () => true,
        attempt,
        peer: true,
      });
    },
  }),
});

export type TodoStartActions = ReturnType<typeof createTodoStart>;
