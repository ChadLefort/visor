import {
  type LinkedRunLook,
  LinkedRunReplySchema,
  type LinkedRunRequest,
} from '@visor/shared/linked-runs';
import { WorkflowControlError } from '@visor/shared/responses';
import { type ModelChoice, TICKET_KINDS } from '@visor/shared/types';

import { repositoryIdentity } from '@/server/chats/repository-identity';
import { inheritedBy } from '@/server/chats/start-chat-tool';
import type { LinkService } from '@/server/link/service';
import type { StoredItem } from '@/server/workflow/documents';

import type { StoredRun } from './documents';
import type { RunLook } from './run-report';
import type { RunWatchInput } from './split';

/** The other linked instances, as a split reaches them. */
export type Peers = {
  /** Another linked instance by its address or name; never this one. */
  other: (name: string) => { url: string; name: string } | undefined;
  ask: (url: string, request: LinkedRunRequest) => Promise<unknown>;
  /** A checkout's repository by its origin remote, which another instance finds its own by. */
  identity: (path: string) => Promise<string | undefined>;
  /** Asks another instance whether it has a repository or could clone it. */
  repository: (url: string, repository: string) => Promise<unknown>;
};

/**
 * What another instance said about a run: its key and how it stands there, a refusal in plain
 * words, or that it didn't answer, which only means no news.
 */
type PeerAnswer =
  | { kind: 'answered'; key: string; path?: string; look?: LinkedRunLook; removed?: true }
  | { kind: 'refused'; reason: string }
  | { kind: 'away'; reason: string };

type RemoteRun = StoredRun & { instance: NonNullable<StoredRun['instance']> };

/** Whether a run works on another instance. */
export const isRemote = (run: StoredRun): run is RemoteRun => Boolean(run.instance);

const asked = async (
  peers: Peers,
  run: RemoteRun,
  request: LinkedRunRequest,
): Promise<PeerAnswer> => {
  const { name, url } = run.instance;

  // An instance that left the group isn't one to ask, nor one too old to know runs.
  if (!peers.other(url))
    return { kind: 'refused', reason: `${name} isn't linked to this instance any more.` };

  try {
    const reply = LinkedRunReplySchema.safeParse(await peers.ask(url, request));

    if (!reply.success)
      return { kind: 'refused', reason: `${name} answered in a way this instance can't read.` };

    return 'refused' in reply.data
      ? { kind: 'refused', reason: reply.data.refused }
      : { kind: 'answered', ...reply.data };
  } catch (error) {
    // A peer refuses a path it doesn't know the way it refuses a bad key: it predates runs.
    if (error instanceof WorkflowControlError && error.code === 'invalid-request')
      return {
        kind: 'refused',
        reason: `${name} turned the run away. It may need updating to run parts of a split.`,
      };

    return {
      kind: 'away',
      reason: `${name} didn't answer. Start the split again to try once more.`,
    };
  }
};

/** The run's instance with its key and page there, from what that instance answered. */
export const placedOn = (
  instance: RemoteRun['instance'],
  answer: { key: string; path?: string },
): RemoteRun['instance'] => ({
  ...instance,
  key: answer.key,
  ...(answer.path ? { path: answer.path } : {}),
});

const reference = (origin: string, run: RemoteRun) => ({
  origin,
  run: run.key,
  ...(run.chat ? { chat: true as const } : {}),
  ...(run.attempt ? { attempt: run.attempt } : {}),
});

/** Starts the run on its instance, in that instance's checkout of the run's repository. */
export const startRemote = async (
  peers: Peers,
  item: StoredItem,
  run: RemoteRun,
  model: ModelChoice | undefined,
  carry?: { branch: string; from: string },
) => {
  const repository = run.project && (await peers.identity(run.project));

  return asked(peers, run, {
    action: 'start',
    ...reference(item.key, run),
    summary: item.summary.slice(0, 300),
    path: TICKET_KINDS[item.kind].route.replace('$key', item.key),
    title: run.title,
    brief: run.brief ?? run.title,
    ...(model ? { model } : {}),
    ...(repository ? { repository } : {}),
    ...(run.workflow ? { workflow: run.workflow } : {}),
    ...(run.stem ? { stem: run.stem } : {}),
    ...(carry ? { carry } : {}),
    ...inheritedBy(item),
  });
};

/** Asks how the run stands, tells it something, or stops it, on its instance. */
export const askRemote = (
  peers: Peers,
  origin: string,
  run: RemoteRun,
  action:
    | { action: 'look' }
    | { action: 'stop' }
    | { action: 'release'; remove?: true }
    | { action: 'message'; message: string },
) => asked(peers, run, { ...reference(origin, run), ...action });

/**
 * How a run on another instance stands there, as the watcher reads one here. Not answering is no
 * news, never gone; a refusal, like a run that instance no longer has, fails it with the reason.
 */
export const lookRemote = async (
  peers: Peers,
  input: RunWatchInput,
): Promise<RunLook | undefined> => {
  if (!input.instance) return undefined;

  const run: RemoteRun = {
    key: input.run,
    line: 'run',
    title: input.title,
    state: 'working',
    instance: { url: input.instance, name: peers.other(input.instance)?.name ?? input.instance },
    ...(input.chat ? { chat: true as const } : {}),
  };

  const answer = await askRemote(peers, input.orchestrator, run, { action: 'look' });

  if (answer.kind === 'away') return undefined;

  if (answer.kind === 'refused')
    return { state: 'failed', note: answer.reason, mark: `refused:${answer.reason}` };

  return answer.look;
};

// The other linked instances, as a split reaches them.
export const peersOf = (link: () => LinkService): Peers => ({
  other: (name) => {
    const found = link().other(name);

    return found && { url: found.url, name: found.name };
  },
  ask: (url, request) => link().askRun(url, request),
  repository: (url, repository) => link().askRepository(url, { repository }),
  identity: repositoryIdentity,
});

// Why a run on another instance stays there after the owner removed its orchestrator with it.
const stayed = (run: RemoteRun, answer: PeerAnswer) => {
  const { name } = run.instance;

  if (answer.kind === 'away') return `${name} isn't answering, so ${run.title} stays there.`;

  if (answer.kind === 'refused') return `${name} turned it away, so ${run.title} stays there.`;

  return answer.removed
    ? undefined
    : `${name} needs updating to remove a run, so ${run.title} stays there as a conversation of its own.`;
};

/**
 * Tells the instances that hold a split's runs that its conversation is gone: each stops a run
 * still working and lets every one stand on its own, or with `remove` removes it. One that doesn't
 * answer is left as it is. Says which runs stay where when they were to go.
 */
export const releaseRemote = async (
  peers: Peers,
  origin: string,
  runs: readonly StoredRun[],
  remove = false,
) => {
  const released = await Promise.all(
    runs
      // A new run a move started, still getting ready, is released with the rest.
      .flatMap((run) => (run.move?.next && !run.move.done ? [run, run.move.next] : [run]))
      .filter(isRemote)
      .map(async (run) => {
        const answer = await askRemote(peers, origin, run, {
          action: 'release',
          ...(remove ? { remove: true as const } : {}),
        });

        return remove ? stayed(run, answer) : undefined;
      }),
  );

  return released.filter((note) => note !== undefined);
};
