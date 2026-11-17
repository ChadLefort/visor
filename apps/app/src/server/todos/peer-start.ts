import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import type { LinkMember } from '@visor/shared/link';
import {
  type LinkedTodoReply,
  LinkedTodoReplySchema,
  type LinkedTodoRequest,
  LinkedTodoRequestSchema,
} from '@visor/shared/linked-todos';
import { parseRequest, RequestError, WorkflowControlError } from '@visor/shared/responses';
import {
  type Todo,
  type TodoProgress,
  todoStartKind,
  type TodoWork,
} from '@visor/shared/todo-list';

import { createPromiseCache } from '@/server/cache/promises';

const logger = getLogger(['visor', 'todos', 'peers']);

/** The other linked instances, as a to-do's Start reaches them. */
export type TodoPeers = {
  /** This instance's own address, while it's linked. */
  self: () => string | undefined;
  /** The other linked instances' addresses. */
  members: () => string[];
  /** Another linked instance, by its address. */
  other: (url: string) => { name: string } | undefined;
  /** The linked instance a call comes from, by its link key. */
  caller: (headers: Headers) => LinkMember | undefined;
  ask: (url: string, request: LinkedTodoRequest) => Promise<unknown>;
  /** A project's repository by its origin remote, which another instance finds its checkout by. */
  identity: (path: string) => Promise<string | undefined>;
};

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

// One press, the same on every retry of it: named from the to-do and the version pressed.
const attemptOf = (todo: Todo) =>
  createHash('sha256').update(`${todo.id} ${todo.updatedAt}`).digest('hex').slice(0, 32);

const call = async (peers: TodoPeers, url: string, name: string, request: LinkedTodoRequest) => {
  try {
    return await peers.ask(url, request);
  } catch (error) {
    // A refusal is an answer, so a request turned away means one too old to know the path.
    if (error instanceof WorkflowControlError && error.code === 'invalid-request')
      throw invalid(`${name} needs updating before it can start to-dos.`);

    throw new WorkflowControlError(
      'unavailable',
      `${name} doesn't answer. Try again once it's back.`,
    );
  }
};

// The repository the project's checkout is, for the other instance to find its own; a project it
// can't name goes by its folder, which may be that instance's own.
const repositoryOf = async (peers: TodoPeers, todo: Todo) => {
  if (!todo.project || todoStartKind(todo) === 'ticket') return {};

  const repository = await peers.identity(todo.project);

  return repository ? { repository } : {};
};

/** What another linked instance said of some to-dos' work there, by id; nothing when it didn't answer. */
type Looked = { url: string; progress?: Record<string, TodoProgress> };

const lookOn = async (peers: TodoPeers, url: string, todos: string[]): Promise<Looked> => {
  try {
    const reply = LinkedTodoReplySchema.safeParse(await peers.ask(url, { action: 'look', todos }));

    return reply.success && 'progress' in reply.data
      ? { url, progress: reply.data.progress }
      : { url };
  } catch {
    return { url };
  }
};

// Every other linked instance, asked at once how these to-dos' work stands there.
const lookAround = (peers: TodoPeers | undefined, todos: string[]) =>
  peers ? Promise.all(peers.members().map((url) => lookOn(peers, url, todos))) : [];

/**
 * Whether a linked instance that doesn't answer leaves a to-do's work unknown, and so stops a press.
 * Only one this instance asked to start the to-do may hold a run for it, so only its silence does;
 * the rest are taken to hold none, and Start goes on without them.
 */
const silenceStops = (todo: Todo, url: string) => Boolean(todo.asked?.includes(url));

// A to-do's work on the first instance with some going, else unknown on a silent one that may hold
// a run for it, else not started.
const workAcross = (looked: readonly Looked[], todo: Todo): TodoWork => {
  for (const { url, progress } of looked) {
    const there = progress?.[todo.id];

    if (there && there.state !== 'not-started') return { ...there, on: url };
  }

  const silent = looked.find(({ url, progress }) => !progress && silenceStops(todo, url));

  return silent ? { state: 'unknown', on: silent.url } : { state: 'not-started' };
};

/**
 * How each to-do's work stands on the other linked instances, from one look at each for the whole
 * list, kept a few seconds. Only the screens read it; a press always asks again.
 */
export const createPeerProgress = (peers: TodoPeers | undefined, now = Date.now) => {
  const looks = createPromiseCache<string, Looked[]>({ ttlMs: 5000, maxEntries: 32, now });

  return async (todos: readonly Todo[]) => {
    const ids = todos.map(({ id }) => id);

    const looked = ids.length
      ? await looks.read(ids.join(' '), async () => lookAround(peers, ids))
      : [];

    return Object.fromEntries(todos.map((todo) => [todo.id, workAcross(looked, todo)]));
  };
};

/**
 * Work going for a to-do on another linked instance, each asked now, or nothing. Refused when one
 * that may hold a run for it doesn't answer.
 */
export const goingElsewhere = async (peers: TodoPeers | undefined, todo: Todo) => {
  const looked = await lookAround(peers, [todo.id]);
  const work = workAcross(looked, todo);

  if (work.state === 'unknown')
    throw new WorkflowControlError(
      'unavailable',
      `${peers?.other(work.on)?.name ?? work.on} doesn't answer, and it may still be working on this.`,
    );

  return work.state === 'not-started' ? undefined : { key: work.key, on: work.on };
};

/**
 * The linked instance Start runs on, when it isn't this one: where its Board task is, or the one
 * chosen for it. A to-do whose Board task is here starts here.
 */
export const targetOf = (peers: TodoPeers | undefined, todo: Todo) => {
  const chosen = todo.start?.instance;

  if (todo.workflow) return todo.workflowOn;

  return chosen && chosen !== peers?.self() ? chosen : undefined;
};

/**
 * Starts the to-do on the linked instance `target`, once `note` has recorded here that it asked, so
 * a reply lost on the way still leaves the note. A refusal started nothing there, so it takes the
 * note back; its reason is one the owner can read.
 */
export const startThere = async (
  peers: TodoPeers | undefined,
  todo: Todo,
  target: string,
  note: (asked: boolean) => Promise<void>,
) => {
  const name = peers?.other(target)?.name;

  if (!peers) throw invalid("This instance isn't linked any more. Start it here.");

  if (!name) throw invalid("That instance isn't linked to this one any more. Choose another.");

  await note(true);

  const request = {
    action: 'start' as const,
    todo: todo.id,
    at: Date.parse(todo.updatedAt),
    attempt: attemptOf(todo),
    ...(await repositoryOf(peers, todo)),
  };

  const reply = LinkedTodoReplySchema.safeParse(await call(peers, target, name, request));

  if (reply.success && 'refused' in reply.data) {
    await note(false);

    throw invalid(`${name}: ${reply.data.refused}`);
  }

  if (!reply.success || !('key' in reply.data))
    throw invalid(`${name} answered in a way this instance can't read.`);

  return { key: reply.data.key, on: target };
};

type PeerDependencies = {
  caller: (headers: Headers) => LinkMember | undefined;
  hasOwner: boolean;
  /** The owner's to-do here by its id, if this instance has it. */
  read: (id: string) => Promise<Todo | undefined>;
  /** How the work Start made here stands for each to-do, none for one this instance lacks. */
  progress: (ids: string[]) => Promise<Record<string, TodoProgress>>;
  /** This instance's checkout of a repository, by its origin remote. */
  projectFor: (repository: string) => Promise<string | undefined>;
  startHere: (todo: Todo, attempt: string) => Promise<{ key: string }>;
};

// The checkout here of the project the asking instance named by its repository.
const projectHere = async (
  dependencies: PeerDependencies,
  todo: Todo,
  repository: string | undefined,
) => {
  if (!repository || !todo.project || todoStartKind(todo) === 'ticket') return todo;

  const project = await dependencies.projectFor(repository);

  if (!project) throw invalid("It doesn't have this to-do's project repository.");

  return { ...todo, project };
};

const answer = async (
  dependencies: PeerDependencies,
  request: LinkedTodoRequest,
): Promise<LinkedTodoReply> => {
  if (request.action === 'look') return { progress: await dependencies.progress(request.todos) };

  const todo = await dependencies.read(request.todo);

  if (!todo)
    return {
      refused: "It hasn't got this to-do. Turn on to-do sync, or try again once it arrives.",
    };

  const progress = (await dependencies.progress([todo.id]))[todo.id];

  if (progress && progress.state !== 'not-started') return { key: progress.key };

  // A retry of a press it already took answers what that press made.
  const retried = todo.started?.find(({ attempt }) => attempt === request.attempt);

  if (retried) return { key: retried.key };

  if (Date.parse(todo.updatedAt) !== request.at)
    return { refused: 'It has another version of this to-do. Try again once to-dos have synced.' };

  const here = await projectHere(dependencies, todo, request.repository);

  return { key: (await dependencies.startHere(here, request.attempt)).key };
};

/**
 * Another linked instance's ask about a to-do both hold: start it here, by this instance's own
 * rules, as the owner pressed Start there, or say how its work here stands. Nothing for a caller
 * that isn't a member; every refusal is an answer, with its reason.
 */
export const createTodoPeer =
  (dependencies: PeerDependencies) =>
  async (headers: Headers, input: unknown): Promise<LinkedTodoReply | undefined> => {
    const caller = dependencies.caller(headers);

    if (!caller) return undefined;

    const request = parseRequest(LinkedTodoRequestSchema, input, 'Name the to-do and the action.');

    // The screens look often, so only a start is worth noting.
    if (request.action === 'look')
      logger.debug('{caller} asked after {count} to-dos.', {
        caller: caller.name,
        count: request.todos.length,
      });
    else
      logger.info('{caller} asked to start to-do {id}.', { caller: caller.name, id: request.todo });

    if (!dependencies.hasOwner)
      return { refused: 'No owner is signed in there to start work for.' };

    try {
      return await answer(dependencies, request);
    } catch (error) {
      if (error instanceof RequestError) return { refused: error.message };

      throw error;
    }
  };
