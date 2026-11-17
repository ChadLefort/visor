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
import { type Todo, type TodoProgress, todoStartKind, todoWorkOn } from '@visor/shared/todo-list';

const logger = getLogger(['visor', 'todos', 'peers']);

/** The other linked instances, as a to-do's Start reaches them. */
export type TodoPeers = {
  /** This instance's own address, while it's linked. */
  self: () => string | undefined;
  /** Another linked instance, by its address. */
  other: (url: string) => { name: string } | undefined;
  /** The linked instance a call comes from, by its link key. */
  caller: (headers: Headers) => LinkMember | undefined;
  ask: (url: string, request: LinkedTodoRequest) => Promise<unknown>;
  /** A project's repository by its origin remote, which another instance finds its checkout by. */
  identity: (path: string) => Promise<string | undefined>;
};

type Answer = Exclude<LinkedTodoReply, { refused: string }>;

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

const UNREADABLE = "That instance answered in a way this one can't read.";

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

/** Asks another linked instance about a to-do, with its refusals as reasons the owner can read. */
const askPeer = async (
  peers: TodoPeers,
  url: string,
  request: LinkedTodoRequest,
): Promise<Answer> => {
  const name = peers.other(url)?.name;

  if (!name) throw invalid("That instance isn't linked to this one any more. Choose another.");

  const reply = LinkedTodoReplySchema.safeParse(await call(peers, url, name, request));

  if (!reply.success) throw invalid(`${name} answered in a way this instance can't read.`);

  if ('refused' in reply.data) throw invalid(`${name}: ${reply.data.refused}`);

  return reply.data;
};

// The repository the project's checkout is, for the other instance to find its own; a project it
// can't name goes by its folder, which may be that instance's own.
const repositoryOf = async (peers: TodoPeers, todo: Todo) => {
  if (!todo.project || todoStartKind(todo) === 'ticket') return {};

  const repository = await peers.identity(todo.project);

  return repository ? { repository } : {};
};

// The other linked instances a to-do's work is on, where Start ran it or a start made at once.
const instancesOf = (peers: TodoPeers, todo: Todo, except?: string) =>
  [...new Set([todoWorkOn(todo), ...(todo.otherStarts ?? []).map(({ on }) => on)])].flatMap(
    (url) => (url && url !== except && peers.other(url) ? [url] : []),
  );

const lookOn = async (peers: TodoPeers, url: string, todo: Todo) => {
  const reply = await askPeer(peers, url, { action: 'look', todo: todo.id });

  if (!('progress' in reply)) throw invalid(UNREADABLE);

  return reply.progress;
};

// The work going on another instance, by the instance it's on, or nothing going there.
const goingElsewhere = async (peers: TodoPeers, todo: Todo, except?: string) => {
  for (const on of instancesOf(peers, todo, except)) {
    const progress = await lookOn(peers, on, todo);

    if (progress.state !== 'not-started') return { progress, on };
  }

  return undefined;
};

/**
 * How the work Start made on other linked instances stands there, or nothing when it's all here.
 * An instance that left the group can't say, so its work is taken as finished.
 */
export const progressElsewhere = async (
  peers: TodoPeers | undefined,
  todo: Todo,
): Promise<TodoProgress | undefined> => {
  if (!peers || !instancesOf(peers, todo).length) return undefined;

  return (await goingElsewhere(peers, todo))?.progress ?? { state: 'not-started' };
};

// The linked instance Start runs on, when it isn't this one: where its Board task is, or the one
// chosen for it. A to-do whose Board task is here starts here.
const targetOf = (peers: TodoPeers | undefined, todo: Todo) => {
  const chosen = todo.start?.instance;

  if (todo.workflow) return todo.workflowOn;

  return chosen && chosen !== peers?.self() ? chosen : undefined;
};

/**
 * Starts the to-do on the linked instance it runs on, or answers work already going on another,
 * so a ticket never runs twice. Nothing when it all happens here.
 */
export const startElsewhere = async (peers: TodoPeers | undefined, todo: Todo) => {
  const target = targetOf(peers, todo);
  // Work going on another instance answers there; the instance a press goes to checks its own.
  const going = peers && (await goingElsewhere(peers, todo, target));

  if (going) return { key: going.progress.key, on: going.on };

  if (!target) return undefined;

  if (!peers) throw invalid("This instance isn't linked any more. Start it here.");

  const reply = await askPeer(peers, target, {
    action: 'start',
    todo: todo.id,
    at: Date.parse(todo.updatedAt),
    attempt: attemptOf(todo),
    ...(await repositoryOf(peers, todo)),
  });

  if (!('key' in reply)) throw invalid(UNREADABLE);

  return { key: reply.key, on: target };
};

type PeerDependencies = {
  caller: (headers: Headers) => LinkMember | undefined;
  hasOwner: boolean;
  /** The owner's to-do here by its id, if this instance has it. */
  read: (id: string) => Promise<Todo | undefined>;
  progress: (todo: Todo) => Promise<TodoProgress>;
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
  const todo = await dependencies.read(request.todo);

  if (!todo)
    return {
      refused: "It hasn't got this to-do. Turn on to-do sync, or try again once it arrives.",
    };

  const progress = await dependencies.progress(todo);

  if (request.action === 'look') return { progress };

  if (progress.state !== 'not-started') return { key: progress.key };

  // A retry of a press it already took answers what that press made.
  if (todo.started && !todo.started.on && todo.started.attempt === request.attempt)
    return { key: todo.started.key };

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

    logger.info('{caller} asked to {action} to-do {id}.', {
      caller: caller.name,
      action: request.action,
      id: request.todo,
    });

    if (!dependencies.hasOwner)
      return { refused: 'No owner is signed in there to start work for.' };

    try {
      return await answer(dependencies, request);
    } catch (error) {
      if (error instanceof RequestError) return { refused: error.message };

      throw error;
    }
  };
