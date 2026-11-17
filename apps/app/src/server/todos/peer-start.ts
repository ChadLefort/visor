import { createHash } from 'node:crypto';

import { getLogger } from '@logtape/logtape';
import type { LinkMember } from '@visor/shared/link';
import {
  type LinkedTodoProgress,
  type LinkedTodoReply,
  LinkedTodoReplySchema,
  type LinkedTodoRequest,
  LinkedTodoRequestSchema,
  LOOK_MAX,
} from '@visor/shared/linked-todos';
import { parseRequest, RequestError, WorkflowControlError } from '@visor/shared/responses';
import { isGoing, type Todo, type TodoWork } from '@visor/shared/todo-list';
import { sameWords, todoStartKind } from '@visor/shared/todo-start';
import * as z from 'zod/mini';

import { createPromiseCache } from '@/server/cache/promises';
import type { SyncRecord } from '@/server/link/record-store';

const logger = getLogger(['visor', 'todos', 'peers']);

/** The other linked instances, as a todo's Start reaches them. */
export type TodoPeers = {
  /** This instance's own address, while it's linked. */
  self: () => string | undefined;
  /** The other linked instances' addresses. */
  members: () => string[];
  /** Another linked instance, by its address. */
  other: (url: string) => { name: string } | undefined;
  /** The linked instance a call comes from, by its link key. */
  caller: (headers: Headers) => LinkMember | undefined;
  /** Asks another linked instance, waiting `ms` for it, or the usual while for a start. */
  ask: (url: string, request: LinkedTodoRequest, ms?: number) => Promise<unknown>;
  /** A project's repository by its origin remote, which another instance finds its checkout by. */
  identity: (path: string) => Promise<string | undefined>;
  /** This instance's synced record of a todo, for another instance to catch up with. */
  record: (id: string) => Promise<SyncRecord | undefined>;
  /** Keeps another instance's newer record of a todo, while todo sync is on. */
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
    if (error instanceof WorkflowControlError && error.code === 'invalid-request')
      throw invalid(`${name} needs updating before it can start todos.`);

    throw unanswered(name);
  }
};

// The repository the project's checkout is, for the other instance to find its own; a project it
// can't name goes by its folder, which may be that instance's own.
const repositoryOf = async (peers: TodoPeers, todo: Todo) => {
  if (!todo.project || todoStartKind(todo) === 'ticket') return {};

  const repository = await peers.identity(todo.project);

  return repository ? { repository } : {};
};

/** How long a look waits for each instance: for the screens' answers, and for a press. */
const LOOK_MS = { progress: 1500, press: 3000 };

/**
 * How long the screens take an instance that just didn't answer as silent rather than wait on it
 * again, longer than they take to ask again.
 */
const QUIET_MS = 30_000;

/** One instance's answer to a look; `old` when it turned the look away, too old to know it. */
type Looked = { url: string; progress?: Record<string, LinkedTodoProgress>; old?: true };

type LookHow = { ms: number; alone?: boolean; quiet?: boolean; to?: readonly string[] };

// A long list goes in several looks, and one that fails leaves the instance silent.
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

    return { url, progress: Object.assign({}, ...parts) as Looked['progress'] };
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

// The first answer in one of `states`, on the instance that holds the run: a third instance an
// answer names, or else the one that answered.
const firstIn = (answers: readonly Answer[], states: readonly string[], self?: string) => {
  for (const { url, there } of answers) {
    const on = 'on' in there && there.on ? there.on : url;

    if (states.includes(there.state) && on !== self) return { ...there, on } as TodoWork;
  }

  return undefined;
};

// A todo's work on the first instance with some going; else unknown where an instance says it
// can't tell, or on a silent one that may hold a run for it; else finished on one; else not
// started.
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

// Asks the linked members among `how.to`, or all of them, at once. One that just didn't answer is
// left out of the screens' looks a while, in `quiet`, so they don't wait on it at every read.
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

/** Each instance's last answer for each todo, by `todo instance`, and when it was asked. */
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

// The todo as a look reads it: without the notes that can go.
const withoutSettled = <T extends Pick<Todo, 'id' | 'asked'>>(seen: Seen, todo: T) => {
  const settled = settledNotes(seen, todo);

  return settled.length
    ? { ...todo, asked: (todo.asked ?? []).filter((url) => !settled.includes(url)) }
    : todo;
};

/** Notes that can go, by todo, for the instance to drop. */
export type SettledNotes = Record<string, string[]>;

/**
 * Looks at the other linked instances, each at once with a short wait. One that just didn't answer
 * is remembered a while, so the screens don't wait on it at every read; a press always asks.
 */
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
    /**
     * The screens' answer for each todo from the other instances alone, from one look at each,
     * kept a few seconds, and the notes that can go.
     */
    progress: async (todos: readonly Todo[]) => {
      const ids = todos.map(({ id }) => id);
      const how = { ms: LOOK_MS.progress, quiet: true };
      const looked = await answers.read(ids.join(' '), () => around(ids, how));

      return { work: across(todos, looked), settled: settled(todos) };
    },
    /**
     * Work going for a todo on another linked instance, each asked now, the instances that didn't
     * answer and the notes that can go. Refused when one that may hold a run for it doesn't answer.
     */
    going: async (todo: Todo) => {
      const looked = await around([todo.id], { ms: LOOK_MS.press });
      const work = across([todo], looked)[todo.id];
      const silent = looked.flatMap(({ url, progress, old }) => (progress || old ? [] : [url]));

      // The screens' next answer reads afresh, so what this press started or found shows at once.
      answers.clear();

      if (work?.state === 'unknown')
        throw new WorkflowControlError(
          'unavailable',
          `${peers?.other(work.on)?.name ?? work.on} doesn't answer, and it may still be working on this.`,
        );

      return { silent, settled: settled([todo]), ...(isGoing(work) ? { work } : {}) };
    },
    /**
     * For another instance's look: the instances this one asked to start each todo, asked for
     * their own runs alone, so it can say when one of them doesn't answer.
     */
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

/**
 * The linked instance chosen to run a todo, when it isn't this one. A todo with a local task runs
 * where that task is: here, or nowhere from here when it's on another instance, which Start's own
 * rules refuse.
 */
export const targetOf = (peers: TodoPeers | undefined, todo: Todo) => {
  const chosen = todo.start?.instance;

  if (todo.workflow) return undefined;

  return chosen && chosen !== peers?.self() ? chosen : undefined;
};

// A press as the instance it's sent to reads it, with this instance's record of the todo, so one
// that hasn't had the latest round of sync yet catches up first.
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

    // Settles this press; whether it was the only one, none other on its way or taken.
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
    /** The next stamp. */
    stamp: () => ++count,
    /** When presses of a todo to an instance last settled, or undefined while one is on its way. */
    since: (id: string, url: string) =>
      forwards.has(`${id} ${url}`) ? undefined : (settledAt.get(`${id} ${url}`) ?? 0),
  };
};

export type TodoForwards = ReturnType<typeof createForwards>;

type Forward = {
  peers?: TodoPeers;
  /** The instances that didn't answer this press's look a moment ago. */
  silent: readonly string[];
  forwards: TodoForwards;
  /** Notes here that this instance asked `target`, or takes it back; whether that changed it. */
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

  // Asleep, it can't have it: the press is refused, and nothing is noted or kept for later.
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

  if (reply.success && 'key' in reply.data)
    return { key: reply.data.key, on: target, state: reply.data.state ?? 'in-progress' };

  if (!reply.success || !('refused' in reply.data))
    throw invalid(`${name} answered in a way this instance can't read.`);

  if (added && alone) await note(false);

  throw invalid(`${name}: ${reply.data.refused}`);
};

type PeerDependencies = {
  caller: (headers: Headers) => LinkMember | undefined;
  hasOwner: boolean;
  /** The owner's todo here by its id, if this instance has it. */
  read: (id: string) => Promise<Todo | undefined>;
  /**
   * How the work Start made here stands for each todo, none for one this instance lacks; with
   * `onward`, unknown where an instance this one asked to start it doesn't answer.
   */
  progress: (ids: string[], onward: boolean) => Promise<Record<string, LinkedTodoProgress>>;
  /** Another linked instance's name, for a reason the owner reads. */
  name: (url: string) => string;
  /** This instance's checkout of a repository, by its origin remote. */
  projectFor: (repository: string) => Promise<string | undefined>;
  startHere: (todo: Todo, attempt: string) => Promise<{ key: string }>;
  /** Keeps the asking instance's newer record of the todo, while todo sync is on. */
  catchUp: (record: SyncRecord) => Promise<void>;
};

// The checkout here of the project the asking instance named by its repository.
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

// Work going for the todo, or the run a press with this attempt made here: what a press answers
// rather than start another. One that may be going on an instance that doesn't answer refuses.
const already = async (dependencies: PeerDependencies, todo: Todo, attempt: string) => {
  const progress = (await dependencies.progress([todo.id], true))[todo.id];

  if (progress?.state === 'unknown')
    return {
      refused: `${dependencies.name(progress.on)} doesn't answer, and it may still be working on this.`,
    };

  // A run on a third instance is that instance's to answer; the asking one opens only runs here.
  if (isGoing(progress) && progress.on)
    return { refused: `It's already going on ${dependencies.name(progress.on)}.` };

  if (progress?.state === 'in-progress' || progress?.state === 'needs-you')
    return { key: progress.key, state: progress.state };

  // A press after its run finished asks for new work, as a press here would.
  if (progress?.state === 'finished') return undefined;

  const retried = todo.started?.find((made) => made.attempt === attempt);

  return retried ? { key: retried.key } : undefined;
};

// What a press runs, as the asking instance's record of the todo says it.
const PressedSchema = z.object({
  title: z.string(),
  notes: z.string(),
  project: z.optional(z.string()),
  ticket: z.optional(z.string()),
});

/**
 * Whether a copy here newer than the version pressed still runs what the owner pressed: only what
 * this instance did since changed it, like linking the run it started, and not its words or links.
 */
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
  if (request.action === 'look')
    return { progress: await dependencies.progress(request.todos, !request.alone) };

  if (request.record?.id === request.todo) await dependencies.catchUp(request.record);

  const todo = await dependencies.read(request.todo);

  if (!todo)
    return {
      refused: "It hasn't got this todo. Turn on todo sync, or try again once it arrives.",
    };

  const made = await already(dependencies, todo, request.attempt);

  if (made) return made;

  if (Date.parse(todo.updatedAt) !== request.at && !sameAsPressed(todo, request))
    return { refused: 'It has another version of this todo. Try again once todos have synced.' };

  return startFor(dependencies, todo, request);
};

/**
 * Another linked instance's ask about a todo both hold: start it here, by this instance's own
 * rules, as the owner pressed Start there, or say how its work here stands. Nothing for a caller
 * that isn't a member; every refusal is an answer, with its reason.
 */
export const createTodoPeer =
  (dependencies: PeerDependencies) =>
  async (headers: Headers, input: unknown): Promise<LinkedTodoReply | undefined> => {
    const caller = dependencies.caller(headers);

    if (!caller) return undefined;

    const request = parseRequest(LinkedTodoRequestSchema, input, 'Name the todo and the action.');

    // The screens look often, so only a start is worth noting.
    if (request.action === 'look')
      logger.debug('{caller} asked after {count} todos.', {
        caller: caller.name,
        count: request.todos.length,
      });
    else
      logger.info('{caller} asked to start todo {id}.', { caller: caller.name, id: request.todo });

    if (!dependencies.hasOwner)
      return { refused: 'No owner is signed in there to start work for.' };

    try {
      return await answer(dependencies, request);
    } catch (error) {
      if (error instanceof RequestError) return { refused: error.message };

      throw error;
    }
  };
