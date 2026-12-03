import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import type { LinkMember } from '@visor/shared/link/link';
import {
  LinkedTodoReplySchema,
  LinkedTodoRequestSchema,
  LOOK_MAX,
} from '@visor/shared/link/linked-todos';
import type {
  LinkedTodoProgress,
  LinkedTodoReply,
  LinkedTodoRequest,
} from '@visor/shared/link/linked-todos';
import { parseRequest, RequestError, WorkflowControlError } from '@visor/shared/responses';
import { isGoing } from '@visor/shared/todos/todo-list';
import type { Todo, TodoWork } from '@visor/shared/todos/todo-list';
import { sameWords, todoStartKind } from '@visor/shared/todos/todo-start';
import * as z from 'zod/mini';

import { createPromiseCache } from '~/server/cache/promises';
import type { SyncRecord } from '~/server/link/record-store';

const logger = getLogger(['visor', 'todos', 'peers']);

export type TodoPeers = {
  self: () => string | undefined;
  members: () => string[];
  other: (url: string) => { name: string } | undefined;
  ask: (url: string, request: LinkedTodoRequest, ms?: number) => Promise<unknown>;
  identity: (path: string) => Promise<string | undefined>;
  record: (id: string) => Promise<SyncRecord | undefined>;
  catchUp: (record: SyncRecord) => Promise<void>;
};

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

// One press, the same on every retry of it: named from the todo and the version pressed.
const attemptOf = (todo: Todo) =>
  createHash('sha256').update(`${todo.id} ${todo.updatedAt}`).digest('hex').slice(0, 32);

const unanswered = (name: string) =>
  new WorkflowControlError('unavailable', `${name} doesn't answer. Try again once it's back.`);

const call = async (peers: TodoPeers, url: string, name: string, request: LinkedTodoRequest) => {
  try {
    return await peers.ask(url, request);
  } catch (error) {
    // A refusal is an answer, so a request turned away means one too old to know the path.
    if (error instanceof WorkflowControlError && error.code === 'invalid-request') {
      throw invalid(`${name} needs updating before it can start todos.`);
    }

    throw unanswered(name);
  }
};

// oxlint-disable-next-line visor/comments
// The repository the project's checkout is, for the other instance to find its own; a project it
// can't name goes by its directory, which may be that instance's own.
const repositoryOf = async (peers: TodoPeers, todo: Todo) => {
  if (!todo.project || todoStartKind(todo) === 'ticket') return {};

  const repository = await peers.identity(todo.project);

  return repository ? { repository } : {};
};

const LOOK_MS = { progress: 1500, press: 3000 };

/**
 * How long the screens take an instance that just didn't answer as silent rather than wait on it
 * again, longer than they take to ask again.
 */
const QUIET_MS = 30_000;

/** One instance's answer to a look; `old` when it turned the look away, too old to know it. */
type Looked = { url: string; progress?: Record<string, LinkedTodoProgress>; old?: true };

type LookHow = { ms: number; alone?: boolean; quiet?: boolean; to?: readonly string[] };

const chunks = (ids: readonly string[]) =>
  Array.from({ length: Math.ceil(ids.length / LOOK_MAX) }, (_, index) =>
    ids.slice(index * LOOK_MAX, (index + 1) * LOOK_MAX),
  );

const lookOn = async (peers: TodoPeers, url: string, ids: readonly string[], how: LookHow) => {
  const ask = async (todos: string[]) => {
    const request = {
      action: 'look' as const,
      todos,
      ...(how.alone ? { alone: true as const } : {}),
    };

    const reply = LinkedTodoReplySchema.parse(await peers.ask(url, request, how.ms));

    if (!('progress' in reply)) throw new Error('Not a look.');

    return reply.progress;
  };

  try {
    const parts = await Promise.all(chunks(ids).map(ask));
    const progress: Record<string, LinkedTodoProgress> = {};

    for (const part of parts) Object.assign(progress, part);

    return { url, progress };
  } catch (error) {
    const old = error instanceof WorkflowControlError && error.code === 'invalid-request';

    return old ? { url, old: true as const } : { url };
  }
};

/**
 * Whether a linked instance that doesn't answer leaves a todo's work unknown, and so stops a press.
 * Only one this instance asked to start the todo may hold a run for it, so only its silence does;
 * the rest are taken to hold none, and Start goes on without them. An instance no longer linked
 * stops nothing, whatever the note says.
 */
const silenceStops = (todo: Pick<Todo, 'asked'>, url: string, members: readonly string[]) =>
  members.includes(url) && Boolean(todo.asked?.includes(url));

type Answer = { url: string; there: LinkedTodoProgress };

const firstIn = (
  answers: readonly Answer[],
  states: readonly TodoWork['state'][],
  self?: string,
): TodoWork | undefined => {
  for (const { url, there } of answers) {
    if (there.state === 'not-started' || !states.includes(there.state)) continue;

    const on = there.on ?? url;

    if (on !== self) return { ...there, on };
  }

  return undefined;
};

const workAcross = (
  looked: readonly Looked[],
  todo: Pick<Todo, 'id' | 'asked'>,
  { self, members }: { self?: string; members: readonly string[] },
): TodoWork => {
  const answers = looked.flatMap(({ url, progress }) => {
    const there = progress?.[todo.id];

    return there ? [{ url, there }] : [];
  });

  const silent = looked.find(({ url, progress }) => !progress && silenceStops(todo, url, members));

  return (
    firstIn(answers, ['in-progress', 'needs-you'], self) ??
    firstIn(answers, ['unknown'], self) ??
    (silent ? { state: 'unknown', on: silent.url } : undefined) ??
    firstIn(answers, ['finished'], self) ?? { state: 'not-started' }
  );
};

const lookAround = async (
  peers: TodoPeers | undefined,
  ids: readonly string[],
  how: LookHow,
  { quiet, now, seen }: { quiet: Map<string, number>; now: () => number; seen: Seen },
): Promise<Looked[]> => {
  if (!peers || !ids.length) return [];

  const members = peers.members();

  return Promise.all(
    (how.to ?? members)
      .flatMap((url) => (members.includes(url) ? [url] : []))
      .map(async (url) => {
        if (how.quiet && (quiet.get(url) ?? 0) > now()) return { url };

        const asked = seen.forwards.stamp();
        const looked = await lookOn(peers, url, ids, how);

        for (const [id, there] of Object.entries(looked.progress ?? {})) {
          seen.answers.delete(`${id} ${url}`);
          seen.answers.set(`${id} ${url}`, { state: there.state, asked });
        }

        if (seen.answers.size > 5000) seen.answers.delete(seen.answers.keys().next().value ?? '');

        if (looked.progress) quiet.delete(url);
        else quiet.set(url, now() + QUIET_MS);

        return looked;
      }),
  );
};

type Seen = {
  forwards: TodoForwards;
  answers: Map<string, { state: LinkedTodoProgress['state']; asked: number }>;
};

// The instances a todo's note names that last said, since any press sent there settled, that
// nothing of it is going: they hold no run that silence would hide, so the note can go.
const settledNotes = ({ forwards, answers }: Seen, todo: Pick<Todo, 'id' | 'asked'>) =>
  (todo.asked ?? []).filter((url) => {
    const since = forwards.since(todo.id, url);
    const last = answers.get(`${todo.id} ${url}`);

    return (
      since !== undefined &&
      last !== undefined &&
      last.asked > since &&
      (last.state === 'not-started' || last.state === 'finished')
    );
  });

const withoutSettled = <T extends Pick<Todo, 'id' | 'asked'>>(seen: Seen, todo: T) => {
  const settled = settledNotes(seen, todo);

  return settled.length
    ? { ...todo, asked: (todo.asked ?? []).filter((url) => !settled.includes(url)) }
    : todo;
};

export type SettledNotes = Record<string, string[]>;

export const createLooks = (
  peers: TodoPeers | undefined,
  forwards: TodoForwards,
  now = Date.now,
) => {
  const quiet = new Map<string, number>();
  const seen: Seen = { forwards, answers: new Map() };
  const answers = createPromiseCache<string, Looked[]>({ ttlMs: 5000, maxEntries: 32, now });

  const around = (ids: readonly string[], how: LookHow) =>
    lookAround(peers, ids, how, { quiet, now, seen });

  const across = (todos: readonly Pick<Todo, 'id' | 'asked'>[], looked: readonly Looked[]) => {
    const linked = { self: peers?.self(), members: peers?.members() ?? [] };

    return Object.fromEntries(
      todos.map((todo) => [todo.id, workAcross(looked, withoutSettled(seen, todo), linked)]),
    );
  };

  const settled = (todos: readonly Pick<Todo, 'id' | 'asked'>[]): SettledNotes =>
    Object.fromEntries(
      todos.flatMap((todo) => {
        const urls = settledNotes(seen, todo);

        return urls.length ? [[todo.id, urls]] : [];
      }),
    );

  return {
    progress: async (todos: readonly Todo[]) => {
      const ids = todos.map(({ id }) => id);
      const how = { ms: LOOK_MS.progress, quiet: true };
      const looked = await answers.read(ids.join(' '), () => around(ids, how));

      return { work: across(todos, looked), settled: settled(todos) };
    },
    going: async (todo: Todo) => {
      const looked = await around([todo.id], { ms: LOOK_MS.press });
      const work = across([todo], looked)[todo.id];
      const silent = looked.flatMap(({ url, progress, old }) => (progress || old ? [] : [url]));

      // The screens' next answer reads afresh, so what this press started or found shows at once.
      answers.clear();

      if (work?.state === 'unknown') {
        throw new WorkflowControlError(
          'unavailable',
          `${peers?.other(work.on)?.name ?? work.on} doesn't answer, and it may still be working on this.`,
        );
      }

      return { silent, settled: settled([todo]), ...(isGoing(work) ? { work } : {}) };
    },
    asked: async (todos: readonly Pick<Todo, 'id' | 'asked'>[]) => {
      const to = [...new Set(todos.flatMap(({ asked }) => asked ?? []))];
      const how = { ms: LOOK_MS.progress, alone: true, quiet: true, to };

      return across(
        todos,
        await around(
          todos.map(({ id }) => id),
          how,
        ),
      );
    },
  };
};

export type TodoLooks = ReturnType<typeof createLooks>;

export const targetOf = (peers: TodoPeers | undefined, todo: Todo) => {
  const chosen = todo.start?.instance;

  if (todo.workflow) return undefined;

  return chosen && chosen !== peers?.self() ? chosen : undefined;
};

const startRequest = async (peers: TodoPeers, todo: Todo) => {
  const record = await peers.record(todo.id);

  return {
    action: 'start' as const,
    todo: todo.id,
    at: Date.parse(todo.updatedAt),
    attempt: attemptOf(todo),
    ...(record && record.value !== undefined && !record.deleted
      ? { record: { id: record.id, at: record.at, value: record.value } }
      : {}),
    ...(await repositoryOf(peers, todo)),
  };
};

/**
 * The presses sent to other instances, by todo and instance, while they're on their way, and
 * whether one was taken. A refusal takes back the note only when no other press relies on it. Each
 * press and look gets a stamp in one count, so a look is known to have been asked after a press.
 */
export const createForwards = () => {
  const forwards = new Map<string, { flying: number; taken: boolean }>();
  const settledAt = new Map<string, number>();
  let count = 0;

  const send = (id: string, url: string) => {
    const key = `${id} ${url}`;
    const entry = forwards.get(key) ?? { flying: 0, taken: false };

    entry.flying += 1;
    forwards.set(key, entry);

    return (taken: boolean) => {
      entry.flying -= 1;
      entry.taken ||= taken;
      settledAt.delete(key);
      settledAt.set(key, ++count);

      if (settledAt.size > 5000) settledAt.delete(settledAt.keys().next().value ?? key);

      if (entry.flying === 0) forwards.delete(key);

      return entry.flying === 0 && !entry.taken;
    };
  };

  return {
    send,
    stamp: () => ++count,
    since: (id: string, url: string) =>
      forwards.has(`${id} ${url}`) ? undefined : (settledAt.get(`${id} ${url}`) ?? 0),
  };
};

export type TodoForwards = ReturnType<typeof createForwards>;

type Forward = {
  peers?: TodoPeers;
  silent: readonly string[];
  forwards: TodoForwards;
  note: (asked: boolean) => Promise<boolean>;
};

/**
 * Starts the todo on the linked instance `target`, once `note` has recorded here that it asked, so
 * a reply lost on the way still leaves the note. A refusal started nothing for this press, so it
 * takes back a note this press added, never one that stood before it or one another press sent
 * meanwhile relies on; its reason is one the owner can read.
 */
export const startThere = async (
  { peers, silent, forwards, note }: Forward,
  todo: Todo,
  target: string,
) => {
  const name = peers?.other(target)?.name;

  if (!peers) throw invalid("This instance isn't linked any more. Start it here.");

  if (!name) throw invalid("That instance isn't linked to this one any more. Choose another.");

  if (silent.includes(target)) throw unanswered(name);

  const settle = forwards.send(todo.id, target);
  let added = false;
  let answer: unknown;

  try {
    added = await note(true);
    answer = await call(peers, target, name, await startRequest(peers, todo));
  } catch (error) {
    // A request turned away started nothing; an answer lost on the way may have, as one taken did.
    const turnedAway = error instanceof WorkflowControlError && error.code === 'invalid-request';

    if (settle(!turnedAway) && added && turnedAway) await note(false);

    throw error;
  }

  const reply = LinkedTodoReplySchema.safeParse(answer);
  const taken = reply.success && 'key' in reply.data;
  const alone = settle(taken);

  if (reply.success && 'key' in reply.data) {
    return { key: reply.data.key, on: target, state: reply.data.state ?? 'in-progress' };
  }

  if (!reply.success || !('refused' in reply.data)) {
    throw invalid(`${name} answered in a way this instance can't read.`);
  }

  if (added && alone) await note(false);

  throw invalid(`${name}: ${reply.data.refused}`);
};

type PeerDependencies = {
  hasOwner: boolean;
  read: (id: string) => Promise<Todo | undefined>;
  progress: (ids: string[], onward: boolean) => Promise<Record<string, LinkedTodoProgress>>;
  name: (url: string) => string;
  projectFor: (repository: string) => Promise<string | undefined>;
  startHere: (todo: Todo, attempt: string) => Promise<{ key: string }>;
  catchUp: (record: SyncRecord) => Promise<void>;
};

const projectHere = async (
  dependencies: PeerDependencies,
  todo: Todo,
  repository: string | undefined,
) => {
  if (!repository || !todo.project || todoStartKind(todo) === 'ticket') return todo;

  const project = await dependencies.projectFor(repository);

  if (!project) throw invalid("It doesn't have this todo's project repository.");

  return { ...todo, project };
};

const already = async (dependencies: PeerDependencies, todo: Todo, attempt: string) => {
  const progress = (await dependencies.progress([todo.id], true))[todo.id];

  if (progress?.state === 'unknown') {
    return {
      refused: `${dependencies.name(progress.on)} doesn't answer, and it may still be working on this.`,
    };
  }

  // A run on a third instance is that instance's to answer; the asking one opens only runs here.
  if (isGoing(progress) && progress.on) {
    return { refused: `It's already going on ${dependencies.name(progress.on)}.` };
  }

  if (progress?.state === 'in-progress' || progress?.state === 'needs-you') {
    return { key: progress.key, state: progress.state };
  }

  // A press after its run finished asks for new work, as a press here would.
  if (progress?.state === 'finished') return undefined;

  const retried = todo.started?.find((made) => made.attempt === attempt);

  return retried ? { key: retried.key } : undefined;
};

const PressedSchema = z.object({
  title: z.string(),
  notes: z.string(),
  project: z.optional(z.string()),
  ticket: z.optional(z.string()),
});

const sameAsPressed = (todo: Todo, request: Extract<LinkedTodoRequest, { action: 'start' }>) => {
  const pressed = PressedSchema.safeParse(request.record?.value);

  return (
    pressed.success &&
    Date.parse(todo.updatedAt) > request.at &&
    sameWords(todo, pressed.data) &&
    todo.project === pressed.data.project &&
    todo.ticket === pressed.data.ticket
  );
};

const startFor = async (
  dependencies: PeerDependencies,
  todo: Todo,
  request: Extract<LinkedTodoRequest, { action: 'start' }>,
) => {
  const here = await projectHere(dependencies, todo, request.repository);

  try {
    const { key } = await dependencies.startHere(here, request.attempt);
    const now = (await dependencies.progress([todo.id], false))[todo.id];

    // A ticket's finished run opens again rather than starting more, and says so.
    return { key, ...(now && 'key' in now && now.key === key ? { state: now.state } : {}) };
  } catch (error) {
    // A press that lost to another at once answers the run the other made: it's this todo's.
    const now = await dependencies.read(todo.id);
    const made = now && (await already(dependencies, now, request.attempt));

    if (made && 'key' in made) return made;

    throw error;
  }
};

const answer = async (
  dependencies: PeerDependencies,
  request: LinkedTodoRequest,
): Promise<LinkedTodoReply> => {
  if (request.action === 'look') {
    return { progress: await dependencies.progress(request.todos, !request.alone) };
  }

  if (request.record?.id === request.todo) await dependencies.catchUp(request.record);

  const todo = await dependencies.read(request.todo);

  if (!todo) {
    return {
      refused: "It hasn't got this todo. Turn on todo sync, or try again once it arrives.",
    };
  }

  const made = await already(dependencies, todo, request.attempt);

  if (made) return made;

  if (Date.parse(todo.updatedAt) !== request.at && !sameAsPressed(todo, request)) {
    return { refused: 'It has another version of this todo. Try again once todos have synced.' };
  }

  return startFor(dependencies, todo, request);
};

export const createTodoPeer =
  (dependencies: PeerDependencies) =>
  async (caller: LinkMember, input: unknown): Promise<LinkedTodoReply> => {
    const request = parseRequest(LinkedTodoRequestSchema, input, 'Name the todo and the action.');

    // The screens look often, so only a start is worth noting.
    if (request.action === 'look') {
      logger.debug('{caller} asked after {count} todos.', {
        caller: caller.name,
        count: request.todos.length,
      });
    } else {
      logger.info('{caller} asked to start todo {id}.', { caller: caller.name, id: request.todo });
    }

    if (!dependencies.hasOwner) {
      return { refused: 'No owner is signed in there to start work for.' };
    }

    try {
      return await answer(dependencies, request);
    } catch (error) {
      if (error instanceof RequestError) return { refused: error.message };

      throw error;
    }
  };
