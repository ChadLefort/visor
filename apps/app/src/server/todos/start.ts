import type { Context } from '@earendil-works/chord/context';
import type { Tx } from '@earendil-works/pi-durable';
import type { StartVm } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { RequestError } from '@visor/shared/responses';
import { newChatKey } from '@visor/shared/tasks/local-tasks';
import { isGoing, MAX_STARTS, preferredWork } from '@visor/shared/todos/todo-list';
import type { Todo, TodoProgress, TodoWork } from '@visor/shared/todos/todo-list';
import type { TodoStartInput } from '@visor/shared/todos/todo-requests';
import {
  startsElsewhere,
  todoConversationKeys,
  todoMessage,
  todoPlace,
  todoProgress,
  todoStartKind,
  todoStartRefusal,
} from '@visor/shared/todos/todo-start';
import type { TodoStartKind } from '@visor/shared/todos/todo-start';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';
import { workflowChoices } from '@visor/shared/workflow/workflow-config';

import { ownerOf } from '~/server/auth/owner';
import type { OwnerPrincipal } from '~/server/auth/principal';
import type { ChatStarter } from '~/server/chats/actions';
import { projectDirectories } from '~/server/chats/projects';
import { checkoutOf } from '~/server/git/repository-identity';
import { JiraIntakeError } from '~/server/jira/intake';
import { startJiraTicket } from '~/server/jira/runtime';
import type { SyncRecord } from '~/server/link/record-store';
import { addLocalTask } from '~/server/local-tasks/actions';
import type { LocalTaskActions, TaskStart } from '~/server/local-tasks/actions';
import { LocalTasksDoc } from '~/server/local-tasks/documents';
import type { FeatureContext } from '~/server/runtime/feature-context';
import type { ReadSettings } from '~/server/settings/repository';
import type { VmVisors } from '~/server/vm-visors/service';
import type { AdmissionLink } from '~/server/workflow/engine';

import { linkTodoConversation } from './actions';
import { chatsInVms, conversationsIn } from './conversations';
import {
  bumpRevision,
  OWNER_REQUIRED,
  publicTodo,
  requireTodo,
  stampOf,
  TodoListDoc,
} from './documents';
import { createForwards, createLooks, createTodoPeer, startThere } from './peer-start';
import type { SettledNotes, TodoForwards, TodoLooks, TodoPeers } from './peer-start';

type TodoStartDeps = FeatureContext & {
  owner?: OwnerPrincipal;
  now?: () => number;
  vmVisors: () => Pick<VmVisors, 'listed' | 'runsIn' | 'start'>;
  readSettings: ReadSettings;
  startChat: (
    link: AdmissionLink,
    how: { literal: boolean; peer: boolean },
  ) => (input: Parameters<ChatStarter>[0], owner: OwnerPrincipal) => Promise<{ key: string }>;
  jira: Parameters<typeof startJiraTicket>[0];
  startLocalTask: LocalTaskActions['startLocalTask'];
  agentFor: (model: ModelChoice) => Promise<AgentSettings>;
  peers: TodoPeers;
};

type TodoStartOptions = TodoStartDeps & {
  looks: TodoLooks;
  forwards: TodoForwards;
  starting: Map<string, string>;
};

type Run = {
  owner: OwnerPrincipal;
  revision: number;
  context: Context;
  authorized: () => Promise<boolean>;
  attempt?: string;
  peer?: true;
  vm?: StartVm;
};

type Press = Run & { todo: Todo; start: TaskStart; inVms: readonly Ticket[] };

const invalid = (message: string) => new RequestError('invalid-request', message);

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

type Progressed = Pick<Todo, 'id' | 'started' | 'workflow' | 'ticket' | 'project' | 'start'>;

const runOf = (todo: Progressed, tasks: Tasks) => {
  const kind = todoStartKind(todo);

  if (kind === 'ticket') return todo.ticket;

  const task = kind === 'project' && todo.workflow ? tasks[todo.workflow] : undefined;

  return task && (task.ticketKey ?? todo.workflow);
};

const finishedRun = (todo: Progressed, tasks: Tasks, rows: readonly { key: string }[]) => {
  const keys = new Set(rows.map(({ key }) => key));
  const run = runOf(todo, tasks);

  if (todoStartKind(todo) !== 'chat') return run && keys.has(run) ? run : undefined;

  return todo.started?.findLast(({ key }) => keys.has(key))?.key;
};

const progressHere = async (
  options: TodoStartOptions,
  todos: readonly Progressed[],
  context: Context,
) => {
  const inVms = await chatsInVms(options);

  return options.harness().commit(async (tx) => {
    const { tasks } = await tx.doc(LocalTasksDoc, options.root().id);

    const keys = todos.flatMap((todo) => {
      const run = runOf(todo, tasks);

      return [...todoConversationKeys(todo), ...(run ? [run] : [])];
    });

    const rows = [
      ...(await conversationsIn(tx, options.root().id, [...new Set(keys)])),
      ...inVms.filter(({ key }) => keys.includes(key)),
    ];

    return Object.fromEntries(
      todos.map((todo): [string, TodoProgress] => {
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
};

const NOT_STARTED = { state: 'not-started' } as const;

const workGoing = async (options: TodoStartOptions, todo: Todo, context: Context) => {
  const here = (await progressHere(options, [todo], context))[todo.id] ?? NOT_STARTED;

  if (isGoing(here)) return { work: here, silent: [], settled: {} };

  return involved(options, todo) ? options.looks.going(todo) : { silent: [], settled: {} };
};

const involved = (options: TodoStartOptions, todo: Todo) =>
  Boolean(startsElsewhere(todo, options.peers.self()) || todo.asked?.length);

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

const onBoard = async (options: TodoStartOptions, key: string, { context, inVms }: Press) =>
  inVms.some((chat) => chat.key === key) ||
  options
    .harness()
    .commit(
      async (tx) => (await conversationsIn(tx, options.root().id, [key])).length > 0,
      context,
    );

// What Start made here goes on this instance's own record of the todo, so a press again answers
// it while it goes. It isn't an edit: sync never carries it, so the todo isn't stamped.
const recordStart = async (
  tx: Tx,
  options: TodoStartOptions,
  press: Pick<Press, 'todo' | 'owner' | 'attempt' | 'inVms'>,
  key: string,
) => {
  const todo = await storedTodo(options, tx, press.todo.id, press.owner);
  const start = { key, at: stampOf(options), ...(press.attempt ? { attempt: press.attempt } : {}) };
  const started = todo.started ?? [];

  if (started.some((made) => made.key === key)) return;

  todo.started = [
    ...(started.length < MAX_STARTS
      ? started
      : await withoutOldestFinished(tx, options, started, press.inVms)),
    start,
  ];
};

const withoutOldestFinished = async (
  tx: Tx,
  options: TodoStartOptions,
  started: NonNullable<Todo['started']>,
  inVms: readonly Ticket[],
) => {
  const here = await conversationsIn(
    tx,
    options.root().id,
    started.map(({ key }) => key),
  );

  const rows = [...here, ...inVms];

  const finished = started.findIndex(
    (made) => todoProgress({ started: [made] }, rows).state === 'not-started',
  );

  if (finished < 0) {
    throw invalid(`This todo has ${MAX_STARTS} runs going here. Finish or archive one first.`);
  }

  return started.toSpliced(finished, 1);
};

const noteAsked = (options: TodoStartOptions, run: Run, id: string, url: string, asked: boolean) =>
  options.root().commit(async (tx) => {
    const todo = await storedTodo(options, tx, id, run.owner);
    const had = todo.asked?.includes(url) ?? false;
    const others = (todo.asked ?? []).filter((item) => item !== url);
    const notes = asked ? [...others, url].slice(-20) : others;

    if (notes.length) todo.asked = notes;
    else delete todo.asked;

    return had !== asked;
  }, run.context);

// Notes toward instances no longer linked stop nothing, so a press that sees one drops it. Only
// while this instance is linked, so a link still loading drops none.
const withoutUnlinked = async (options: TodoStartOptions, run: Run, todo: Todo) => {
  const members = options.peers.members();

  if (!options.peers.self() || (todo.asked ?? []).every((url) => members.includes(url))) return;

  await options.root().commit(async (tx) => {
    const stored = await storedTodo(options, tx, todo.id, run.owner);
    const kept = (stored.asked ?? []).filter((url) => members.includes(url));

    if (kept.length) stored.asked = kept;
    else delete stored.asked;
  }, run.context);
};

const forgetSettled = async (
  options: TodoStartOptions,
  owner: OwnerPrincipal,
  settled: SettledNotes,
  context: Context,
) => {
  if (!Object.keys(settled).length) return;

  await options.root().commit(async (tx) => {
    const { todos } = await tx.doc(TodoListDoc, options.root().id);

    for (const [id, urls] of Object.entries(settled)) {
      const stored = Object.hasOwn(todos, id) ? todos[id] : undefined;

      if (stored?.owner.id !== owner.id || !stored.asked) continue;

      const kept = stored.asked.filter((url) => !urls.includes(url));

      if (kept.length) stored.asked = kept;
      else delete stored.asked;
    }
  }, context);
};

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

const chatVm = async ({ vmVisors }: TodoStartOptions, { todo, vm }: Press) =>
  vm === undefined && todo.project
    ? vmVisors().runsIn.usual({ folder: todo.project, mode: 'folder' })
    : vm;

const startChat = async (options: TodoStartOptions, press: Press) => {
  const { todo, start, owner } = press;
  const vm = await chatVm(options, press);

  const how = { literal: Boolean(press.peer || !todo.ownerWrote), peer: Boolean(press.peer) };

  const link = linkFrom(options, press);

  const input = {
    content: todoMessage(todo),
    mode: vm === NEW_VM ? ('worktree' as const) : ('folder' as const),
    ...(todo.project ? { folder: todo.project } : {}),
    ...(start.agent ? { agent: start.agent } : {}),
    ...(todo.ticket ? { links: { linkedTicket: { key: todo.ticket } } } : {}),
  };

  if (vm) {
    const key = newChatKey();

    await options.vmVisors().start(
      { ...input, vm },
      {
        key,
        owner,
        link: () => options.root().commit((tx) => link(tx, key), press.context),
        ...(press.peer ? { origin: 'agent' as const, limits: { guarded: true as const } } : {}),
      },
    );

    return key;
  }

  const chat = await options.startChat(link, how)(
    { ...input, vm: null, planningSource: { kind: 'todo', id: todo.id } },
    owner,
  );

  return chat.key;
};

const startTicket = async (options: TodoStartOptions, key: string, press: Press) => {
  if (await onBoard(options, key, press)) {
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
        start: { ...press.start, vm: press.vm, link: linkFrom(options, press) },
      }),
    );

    return ticket.key;
  } catch (error) {
    if (error instanceof JiraIntakeError) {
      throw new RequestError(
        error.status === 503 ? 'unavailable' : 'invalid-request',
        error.message,
      );
    }

    throw error;
  }
};

const addTodoTask = (
  options: TodoStartOptions,
  press: Pick<Press, 'todo' | 'owner' | 'revision' | 'context'>,
) =>
  options.root().commit(async (tx) => {
    const { todo, owner } = press;
    const stored = await storedTodo(options, tx, todo.id, owner);

    if (stored.revision !== press.revision || stored.workflow) {
      throw new RequestError('stale', 'The todo changed. Refresh before trying again.');
    }

    const task = await addLocalTask(
      tx,
      options.root().id,
      {
        title: todo.title,
        body: todo.notes,
        ...(todo.project ? { repository: todo.project } : {}),
      },
      owner,
    );

    stored.workflow = task.id;
    bumpRevision(stored, stampOf(options));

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
      { revision: task.revision, vm: press.vm },
      press.owner,
      press.context,
      press.start,
    ),
  );

  if (!press.todo.started?.some(({ key }) => key === run.key)) {
    await options.root().commit((tx) => recordStart(tx, options, press, run.key), press.context);
  }

  return run.key;
};

const startAs = (options: TodoStartOptions, kind: TodoStartKind, press: Press) => {
  if (kind === 'ticket' && press.todo.ticket) return startTicket(options, press.todo.ticket, press);

  return kind === 'project' ? startProject(options, press) : startChat(options, press);
};

const chosenStart = async (options: TodoStartOptions, todo: Todo): Promise<TaskStart> => {
  const { model, workflow } = todo.start ?? {};
  const choices = workflowChoices(await options.readSettings());

  if (workflow && todoStartKind(todo) !== 'chat' && !choices.some(({ id }) => id === workflow)) {
    throw invalid("This todo's workflow isn't on this instance. Choose another workflow.");
  }

  return {
    ...(model ? { agent: await options.agentFor(model) } : {}),
    ...(workflow ? { workflow } : {}),
  };
};

const withoutDeletedTask = async (options: TodoStartOptions, todo: Todo, run: Run) => {
  if (!todo.workflow || todo.workflowOn) return { todo, run };

  const local = await options.harness().snapshot(LocalTasksDoc, options.root().id, run.context);

  if (local?.tasks[todo.workflow]) return { todo, run };

  await options.root().commit(async (tx) => {
    const stored = await storedTodo(options, tx, todo.id, run.owner);

    if (stored.revision !== run.revision) {
      throw new RequestError('stale', 'The todo changed. Refresh before trying again.');
    }

    delete stored.workflow;
    bumpRevision(stored, stampOf(options));
  }, run.context);

  const fresh = await readTodo(options, todo.id, run.owner, run.context);

  return { todo: fresh, run: { ...run, revision: fresh.revision } };
};

const startHere = async (options: TodoStartOptions, pressed: Todo, pressedRun: Run) => {
  const { todo, run } = await withoutDeletedTask(options, pressed, pressedRun);

  const directories = await projectDirectories(options.harness(), options.root(), run.context);
  const refusal = todoStartRefusal(todo, directories);

  if (refusal) throw invalid(refusal);

  const chosen = await chosenStart(options, todo);

  const press = {
    ...run,
    todo,
    start: run.peer ? { ...chosen, peer: true as const } : chosen,
    inVms: await chatsInVms(options),
  };

  const key = await startAs(options, todoStartKind(todo), press);

  return { todo: await readTodo(options, todo.id, run.owner, run.context), key };
};

const startTodo = async (
  options: TodoStartOptions,
  id: string,
  { revision, vm }: TodoStartInput,
  run: Omit<Run, 'revision'>,
) => {
  const todo = await readTodo(options, id, run.owner, run.context, revision);
  const pressed = { ...run, revision, vm };

  await withoutUnlinked(options, pressed, todo);

  const { work: going, silent, settled } = await workGoing(options, todo, run.context);

  await forgetSettled(options, run.owner, settled, run.context);

  if (going?.on) return { todo, key: going.key, on: going.on, progress: going };

  if (going) return { todo, key: going.key, progress: going };

  const target = startsElsewhere(todo, options.peers.self());

  if (target) {
    const note = (asked: boolean) => noteAsked(options, pressed, todo.id, target, asked);
    const there = await startThere({ ...options, silent, note }, todo, target);

    return { todo, key: there.key, on: there.on, progress: there };
  }

  const done = await startHere(options, todo, pressed);

  const progress = await progressHere(options, [done.todo], run.context).then(
    (items) => items[id] ?? NOT_STARTED,
    (): TodoProgress => ({ state: 'in-progress', key: done.key }),
  );

  return { ...done, progress };
};

const signedOutWins = async <T>(authorized: () => Promise<boolean>, start: () => Promise<T>) => {
  try {
    return await start();
  } catch (error) {
    if (!(await authorized().catch(() => false))) {
      throw new RequestError('authentication-required', OWNER_REQUIRED);
    }

    throw error;
  }
};

type Presser = { session: { owner?: OwnerPrincipal }; authorized: () => Promise<boolean> };

const workThere = async (
  options: TodoStartOptions,
  todos: readonly Todo[],
  owner: OwnerPrincipal,
  context: Context,
): Promise<Record<string, TodoWork>> => {
  const some = todos.filter((todo) => involved(options, todo));

  if (!some.length) return {};

  const { work, settled } = await options.looks.progress(some);

  await forgetSettled(options, owner, settled, context);

  return work;
};

const askedAfter = async (options: TodoStartOptions, ids: readonly string[]) => {
  const doc = await options.harness().snapshot(TodoListDoc, options.root().id, options.context);
  const todos = await ownersTodos(options, options.owner, (todo) => ids.includes(todo.id));

  const gone = ids.flatMap((id) =>
    doc?.gone?.[id] && !doc.todos[id] ? [{ id, ...doc.gone[id] }] : [],
  );

  return [...todos, ...gone];
};

const peerProgress = async (options: TodoStartOptions, ids: string[], onward: boolean) => {
  const todos = await askedAfter(options, ids);
  const here = await progressHere(options, todos, options.context);
  const idle = todos.filter(({ id, asked }) => !isGoing(here[id]) && asked?.length);

  const there: Record<string, TodoWork> =
    onward && idle.length ? await options.looks.asked(idle) : {};

  return Object.fromEntries(
    ids.map((id): [string, TodoWork] => [id, preferredWork(here[id], there[id])]),
  );
};

const peerDependencies = (options: TodoStartOptions) => ({
  hasOwner: Boolean(options.owner),
  read: async (id: string) =>
    (await ownersTodos(options, options.owner, (todo) => todo.id === id))[0],
  progress: (ids: string[], onward: boolean) => peerProgress(options, ids, onward),
  name: (url: string) => options.peers.other(url)?.name ?? url,
  projectFor: async (repository: string) =>
    checkoutOf(
      await projectDirectories(options.harness(), options.root(), options.context),
      repository,
    ),
  catchUp: async (record: SyncRecord) => {
    await options.peers.catchUp(record);
  },
  startHere: (todo: Todo, attempt: string) => {
    const owner = ownerOf(options, 'This instance has no owner signed in to start work for.');

    return startHere(options, todo, {
      owner,
      revision: todo.revision,
      context: options.context,
      authorized: async () => true,
      attempt,
      peer: true,
    });
  },
});

const forwardsAndLooks = (deps: TodoStartDeps) => {
  const forwards = createForwards();

  return { forwards, looks: createLooks(deps.peers, forwards, deps.now) };
};

export const createTodoStart = (deps: TodoStartDeps) => {
  const options: TodoStartOptions = { ...deps, ...forwardsAndLooks(deps), starting: new Map() };

  return {
    startTodo: (
      id: string,
      input: TodoStartInput,
      { session, authorized }: Presser,
      context: Context,
    ) =>
      signedOutWins(authorized, () =>
        startTodo(options, id, input, {
          owner: ownerOf(options, OWNER_REQUIRED, session.owner),
          context,
          authorized,
        }),
      ),
    todoRunsIn: async (id: string, owner?: OwnerPrincipal, context = options.context) => {
      const principal = ownerOf(options, OWNER_REQUIRED, owner);

      const todo = await readTodo(options, id, principal, context);

      return options.vmVisors().runsIn.read(todoPlace(todo, options.peers.self()));
    },
    todoProgress: async (id: string, owner?: OwnerPrincipal, context = options.context) => {
      const principal = ownerOf(options, OWNER_REQUIRED, owner);
      const todo = await readTodo(options, id, principal, context);
      const here = (await progressHere(options, [todo], context))[id];
      const there = isGoing(here) ? {} : await workThere(options, [todo], principal, context);

      return preferredWork(here, there[id]);
    },
    todosProgress: async (owner?: OwnerPrincipal, context = options.context) => {
      const principal = ownerOf(options, OWNER_REQUIRED, owner);
      const todos = await ownersTodos(options, principal, (todo) => !todo.completedAt, context);

      return { items: await progressHere(options, todos, context) };
    },
    linkedProgress: async (owner?: OwnerPrincipal, context = options.context) => {
      const principal = ownerOf(options, OWNER_REQUIRED, owner);
      const todos = await ownersTodos(options, principal, (todo) => !todo.completedAt, context);

      const there = await workThere(options, todos, principal, context);

      const here = await progressHere(
        options,
        todos.filter(({ id }) => Object.hasOwn(there, id)),
        context,
      );

      return {
        items: Object.fromEntries(
          Object.entries(there).map(([id, work]): [string, TodoWork] => [
            id,
            preferredWork(here[id], work),
          ]),
        ),
      };
    },
    fromPeer: createTodoPeer(peerDependencies(options)),
  };
};

export type TodoStartActions = ReturnType<typeof createTodoStart>;
