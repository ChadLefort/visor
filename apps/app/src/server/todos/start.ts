import type { Context } from '@earendil-works/chord/context';
import type { Tx } from '@earendil-works/pi-durable';
import { RequestError, WorkflowControlError } from '@visor/shared/responses';
import { MAX_STARTS, type Todo, type TodoProgress } from '@visor/shared/todo-list';
import type { TodoStartInput } from '@visor/shared/todo-requests';
import {
  todoConversationKeys,
  todoMessage,
  todoProgress,
  type TodoStartKind,
  todoStartKind,
  todoStartRefusal,
} from '@visor/shared/todo-start';
import type { AgentSettings, ModelChoice } from '@visor/shared/types';
import { workflowChoices } from '@visor/shared/workflow-config';

import { ownerOf } from '@/server/auth/owner';
import type { OwnerPrincipal } from '@/server/auth/principal';
import type { ChatStarter } from '@/server/chats/actions';
import { projectFolders } from '@/server/chats/projects';
import { JiraIntakeError } from '@/server/jira/intake';
import { startJiraTicket } from '@/server/jira/runtime';
import { addLocalTask, type LocalTaskActions, type TaskStart } from '@/server/local-tasks/actions';
import { LocalTasksDoc } from '@/server/local-tasks/documents';
import type { FeatureContext } from '@/server/runtime/feature-context';
import type { ReadSettings } from '@/server/settings/repository';
import type { AdmissionLink } from '@/server/workflow/engine';

import { linkTodoConversation } from './actions';
import { conversationsIn } from './conversations';
import { bumpRevision, publicTodo, requireTodo, TodoListDoc } from './documents';

type TodoStartDeps = FeatureContext & {
  owner?: OwnerPrincipal;
  now?: () => number;
  readSettings: ReadSettings;
  /**
   * The owner's chat starter, linking each new chat with `link` as it's made. `literal` sends text
   * the owner didn't write word for word.
   */
  startChat: (
    link: AdmissionLink,
    literal: boolean,
  ) => (input: Parameters<ChatStarter>[0], owner: OwnerPrincipal) => Promise<{ key: string }>;
  jira: Parameters<typeof startJiraTicket>[0];
  startLocalTask: LocalTaskActions['startLocalTask'];
  /** The agent settings for a chosen model, refused when it can't run here. */
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
};

type TodoStartOptions = TodoStartDeps & {
  /** The run each start under way here will be, by its to-do, until it lands. */
  starting: Map<string, string>;
};

/** One press of Start as this instance runs it: who pressed, from which revision, and how. */
type Run = {
  owner: OwnerPrincipal;
  revision: number;
  context: Context;
  authorized: () => Promise<boolean>;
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

// The owner's to-dos here that `keep` picks, as they read now.
const ownersTodos = async (
  options: TodoStartOptions,
  owner: OwnerPrincipal | undefined,
  keep: (todo: Todo) => boolean,
  context = options.context,
) => {
  const doc = await options.harness().snapshot(TodoListDoc, options.root().id, context);

  return Object.values(doc?.todos ?? {}).flatMap((todo) =>
    todo.owner.id === owner?.id && keep(todo) ? [publicTodo(todo)] : [],
  );
};

type Tasks = Record<string, { ticketKey?: string }>;

// The run a press of Start would open rather than start: the ticket's, or the local task's.
const runOf = (todo: Todo, tasks: Tasks) => {
  const kind = todoStartKind(todo);

  if (kind === 'ticket') return todo.ticket;

  const task = kind === 'project' && todo.workflow ? tasks[todo.workflow] : undefined;

  return task && (task.ticketKey ?? todo.workflow);
};

/**
 * The finished conversation a press now opens, the ticket's or the local task's run, or for a chat,
 * the last chat Start made, which a press follows on from with another. Only one the board still
 * has: without it, Start starts afresh.
 */
const finishedRun = (todo: Todo, tasks: Tasks, rows: readonly { key: string }[]) => {
  const keys = new Set(rows.map(({ key }) => key));
  const run = runOf(todo, tasks);

  if (todoStartKind(todo) !== 'chat') return run && keys.has(run) ? run : undefined;

  return todo.started?.findLast(({ key }) => keys.has(key))?.key;
};

/**
 * How the work Start made here stands for each to-do, from one read of this instance's own. A start
 * under way counts as going before its run lands.
 */
const progressHere = (options: TodoStartOptions, todos: readonly Todo[], context: Context) =>
  options.harness().commit(async (tx) => {
    const { tasks } = await tx.doc(LocalTasksDoc, options.root().id);

    const keys = todos.flatMap((todo) => {
      const run = runOf(todo, tasks);

      return [...todoConversationKeys(todo), ...(run ? [run] : [])];
    });

    const rows = await conversationsIn(tx, options.root().id, [...new Set(keys)]);

    return Object.fromEntries(
      todos.map((todo): [string, TodoProgress] => {
        // The ticket's run counts whoever started it, from the Jira board too.
        const run = runOf(todo, tasks);
        const progress = todoProgress(todo, rows, run ? [run] : []);
        const starting = options.starting.get(todo.id);
        const finished = finishedRun(todo, tasks, rows);

        if (progress.state !== 'not-started') return [todo.id, progress];

        if (starting) return [todo.id, { state: 'in-progress', key: starting }];

        return [todo.id, finished ? { state: 'finished', key: finished } : progress];
      }),
    );
  }, context);

const NOT_STARTED = { state: 'not-started' } as const;

/** Work going for a to-do here, read now, never from what the screens were told. */
const workGoing = async (options: TodoStartOptions, todo: Todo, context: Context) => {
  const here = (await progressHere(options, [todo], context))[todo.id] ?? NOT_STARTED;

  return here.state === 'in-progress' || here.state === 'needs-you' ? { key: here.key } : undefined;
};

// A start under way here answers as going until its run lands, so a second press meanwhile
// answers it rather than starting another beside it.
const underWay = async <T>(
  options: TodoStartOptions,
  id: string,
  key: string,
  start: () => Promise<T>,
) => {
  options.starting.set(id, key);

  try {
    return await start();
  } finally {
    if (options.starting.get(id) === key) options.starting.delete(id);
  }
};

// Whether a conversation runs under this key here.
const onBoard = (options: TodoStartOptions, key: string, context: Context) =>
  options
    .harness()
    .commit(
      async (tx) => (await conversationsIn(tx, options.root().id, [key])).length > 0,
      context,
    );

// What Start made here goes on this instance's own record of the to-do, so a press again answers
// it while it goes. It isn't an edit: sync never carries it, so the to-do isn't stamped.
const recordStart = async (
  tx: Tx,
  options: TodoStartOptions,
  press: Pick<Press, 'todo' | 'owner'>,
  key: string,
) => {
  const todo = await storedTodo(options, tx, press.todo.id, press.owner);
  const start = { key, at: stamp(options) };
  const started = todo.started ?? [];

  if (started.some((made) => made.key === key)) return;

  todo.started = [
    ...(started.length < MAX_STARTS ? started : await withoutOldestFinished(tx, options, started)),
    start,
  ];
};

// A full record makes room by forgetting the oldest run that has finished, never one still going.
// A press answers work going here first, so a record of nothing but going runs is refused only
// when presses race.
const withoutOldestFinished = async (
  tx: Tx,
  options: TodoStartOptions,
  started: NonNullable<Todo['started']>,
) => {
  const rows = await conversationsIn(
    tx,
    options.root().id,
    started.map(({ key }) => key),
  );

  const finished = started.findIndex(
    (made) => todoProgress({ started: [made] }, rows).state === 'not-started',
  );

  if (finished < 0)
    throw invalid(`This to-do has ${MAX_STARTS} runs going here. Finish or archive one first.`);

  return started.toSpliced(finished, 1);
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

  const chat = await options.startChat(linkFrom(options, press), !todo.ownerWrote)(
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
    const ticket = await underWay(options, press.todo.id, key, () =>
      startJiraTicket(options.jira, key, {
        owner: press.owner,
        authorized: press.authorized,
        signal: press.context.abortSignal ?? new AbortController().signal,
        start: { ...press.start, link: linkFrom(options, press) },
      }),
    );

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

// The local task lands with the todo's link to it, so a second press can't add another, and a
// press after a failed start starts the task already made. Its run goes on the to-do's record only
// once it exists, so a start that failed before then leaves nothing that reads as having run.
const addTodoTask = (
  options: TodoStartOptions,
  press: Pick<Press, 'todo' | 'owner' | 'revision' | 'context'>,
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
        planning: 'ready',
        ...(todo.project ? { repository: todo.project } : {}),
      },
      owner,
    );

    stored.workflow = task.id;
    bumpRevision(stored, stamp(options));

    return task.id;
  }, press.context);

const startProject = async (options: TodoStartOptions, press: Press) => {
  const id = press.todo.workflow ?? (await addTodoTask(options, press));
  const local = await options.harness().snapshot(LocalTasksDoc, options.root().id, press.context);
  const task = local?.tasks[id];

  if (!task) throw invalid("This todo's staged work was deleted. Press Start again.");

  const run = await underWay(options, press.todo.id, id, () =>
    options.startLocalTask(
      id,
      { revision: task.revision },
      press.owner,
      press.context,
      press.start,
    ),
  );

  // The run goes on this instance's record once it exists, one a local task made before had too.
  if (!press.todo.started?.some(({ key }) => key === run.key))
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

// A local task deleted since Start made it leaves the todo to start again by its links.
const withoutDeletedTask = async (options: TodoStartOptions, todo: Todo, run: Run) => {
  if (!todo.workflow || todo.workflowOn) return { todo, run };

  const local = await options.harness().snapshot(LocalTasksDoc, options.root().id, run.context);

  if (local?.tasks[todo.workflow]) return { todo, run };

  await options.root().commit(async (tx) => {
    const stored = await storedTodo(options, tx, todo.id, run.owner);

    if (stored.revision !== run.revision)
      throw new WorkflowControlError('stale', 'The to-do changed. Refresh before trying again.');

    delete stored.workflow;
    bumpRevision(stored, stamp(options));
  }, run.context);

  const fresh = await readTodo(options, todo.id, run.owner, run.context);

  return { todo: fresh, run: { ...run, revision: fresh.revision } };
};

/** Starts the to-do on this instance, by its own rules: its projects, Jira, models and workflows. */
const startHere = async (options: TodoStartOptions, pressed: Todo, pressedRun: Run) => {
  const { todo, run } = await withoutDeletedTask(options, pressed, pressedRun);
  const folders = await projectFolders(options.harness(), options.root(), run.context);
  const refusal = todoStartRefusal(todo, folders);

  if (refusal) throw invalid(refusal);

  const chosen = await chosenStart(options, todo);
  const press = { ...run, todo, start: chosen };
  const key = await startAs(options, todoStartKind(todo), press);

  return { todo: await readTodo(options, todo.id, run.owner, run.context), key };
};

/**
 * One press of Start: the to-do's ticket, its project's staged work or a chat, whichever it calls
 * for. Work already going answers its conversation rather than starting more. The answer says where
 * the work stands now, so the screens show it before they read the list again.
 */
const startTodo = async (
  options: TodoStartOptions,
  id: string,
  { revision }: TodoStartInput,
  run: Omit<Run, 'revision'>,
) => {
  const todo = await readTodo(options, id, run.owner, run.context, revision);
  const going = await workGoing(options, todo, run.context);
  const done = going ? { todo, ...going } : await startHere(options, todo, { ...run, revision });

  // It started, so a read of where it stands that fails still answers it as going.
  const progress = await progressHere(options, [done.todo], run.context).then(
    (items) => items[id] ?? NOT_STARTED,
    (): TodoProgress => ({ state: 'in-progress', key: done.key }),
  );

  return { ...done, progress };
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

// The starts under way are this instance's, made once, so every press and read shares them.
export const createTodoStart = (
  deps: TodoStartDeps,
  options: TodoStartOptions = { ...deps, starting: new Map() },
) => ({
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
  /** How a to-do's work stands here. */
  todoProgress: async (id: string, owner?: OwnerPrincipal, context = options.context) => {
    const todo = await readTodo(options, id, ownerOf(options, OWNER_REQUIRED, owner), context);

    return (await progressHere(options, [todo], context))[id] ?? NOT_STARTED;
  },
  /** How every open to-do's work stands here, by its id. */
  todosProgress: async (owner?: OwnerPrincipal, context = options.context) => {
    const principal = ownerOf(options, OWNER_REQUIRED, owner);
    const todos = await ownersTodos(options, principal, (todo) => !todo.completedAt, context);

    return { items: await progressHere(options, todos, context) };
  },
});

export type TodoStartActions = ReturnType<typeof createTodoStart>;
