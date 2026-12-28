import {
  LINK_REPOSITORY_PATH,
  LINK_RUN_EXEC_PATH,
  LINK_RUN_PATH,
  MAX_ORIGIN_SUMMARY,
} from '@visor/shared/link/link';
import type { PassedWord } from '@visor/shared/link/link';
import type { ModelChoice } from '@visor/shared/models/model-options';
import { itemPage } from '@visor/shared/navigation/web-shell';
import { RequestError } from '@visor/shared/responses';

import type { InstanceRoute } from '~/server/chats/instance-route';
import { inheritedBy } from '~/server/chats/start-chat-tool';
import { repositoryIdentity } from '~/server/git/repository-identity';
import { isUnrecognized, turnedAway } from '~/server/link/peer-call';
import type { StoredItem } from '~/server/workflow/documents';
import { passedWord } from '~/server/workflow/owners-word';
import type { OwnersMessage } from '~/server/workflow/owners-word';

import type { StoredRun } from './documents';
import { LinkedRunReplySchema } from './linked-runs';
import type { LinkedRunExecRequest, LinkedRunLook, LinkedRunRequest } from './linked-runs';
import type { RunLook } from './run-report';
import type { RunWatchInput } from './split';

export type Peers = {
  other: (name: string) => { url: string; name: string } | undefined;
  named: (name: string) => { url: string; name: string };
  ask: (url: string, request: LinkedRunRequest) => Promise<unknown>;
  identity: (path: string) => Promise<string | undefined>;
  repository: (url: string, repository: string) => Promise<unknown>;
  exec: (url: string, request: LinkedRunExecRequest) => Promise<unknown>;
};

type PeerAnswer =
  | { kind: 'answered'; key: string; path?: string; look?: LinkedRunLook; removed?: true }
  | { kind: 'refused'; reason: string }
  | { kind: 'away'; reason: string; unrecognized?: true };

type RemoteRun = StoredRun & { instance: NonNullable<StoredRun['instance']> };

export const isRemote = (run: StoredRun): run is RemoteRun => Boolean(run.instance);

const asked = async (
  peers: Peers,
  run: RemoteRun,
  request: LinkedRunRequest,
): Promise<PeerAnswer> => {
  const { name, url } = run.instance;

  if (!peers.other(url)) {
    return { kind: 'refused', reason: `${name} isn't linked to this instance any more.` };
  }

  try {
    const reply = LinkedRunReplySchema.safeParse(await peers.ask(url, request));

    if (!reply.success) {
      return { kind: 'refused', reason: `${name} answered in a way this instance can't read.` };
    }

    return 'refused' in reply.data
      ? { kind: 'refused', reason: reply.data.refused }
      : { kind: 'answered', ...reply.data };
  } catch (error) {
    if (error instanceof RequestError && error.code === 'invalid-request') {
      const reason = turnedAway(run.instance, error, 'run parts of a split');

      return isUnrecognized(error)
        ? { kind: 'away', reason, unrecognized: true }
        : { kind: 'refused', reason };
    }

    return {
      kind: 'away',
      reason: `${name} didn't answer.${request.action === 'start' ? ' Start the split again to try once more.' : ' Try again once it does.'}`,
    };
  }
};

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

type StartWith = {
  model: ModelChoice | undefined;
  word: OwnersMessage | undefined;
  carry?: { branch: string; from: string } | undefined;
};

export const startRemote = async (
  peers: Peers,
  item: StoredItem,
  run: RemoteRun,
  { model, word, carry }: StartWith,
) => {
  const repository = run.project && (await peers.identity(run.project));

  return asked(peers, run, {
    action: 'start',
    ...reference(item.key, run),
    summary: item.summary.slice(0, MAX_ORIGIN_SUMMARY),
    path: itemPage({ ...item, repository: item.sourceRepo ?? item.repository }),
    title: run.title,
    brief: run.brief ?? run.title,
    ...(model ? { model } : {}),
    ...(repository ? { repository } : {}),
    ...(run.workflow ? { workflow: run.workflow } : {}),
    ...(run.stem ? { stem: run.stem } : {}),
    ...(carry ? { carry } : {}),
    ...(word ? { word: passedWord(word) } : {}),
    ...inheritedBy(item),
  });
};

export const askRemote = (
  peers: Peers,
  origin: string,
  run: RemoteRun,
  action:
    | { action: 'look' }
    | { action: 'stop' }
    | { action: 'release'; remove?: true }
    | { action: 'message'; id: string; message: string; word?: PassedWord },
) => asked(peers, run, { ...reference(origin, run), ...action });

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

  if (answer.kind === 'away') {
    return answer.unrecognized
      ? { state: 'working', note: answer.reason, unrecognized: true, mark: 'unrecognized' }
      : undefined;
  }

  if (answer.kind === 'refused') {
    return { state: 'failed', note: answer.reason, mark: `refused:${answer.reason}` };
  }

  return answer.look;
};

export const peersOf = ({ other, named, ask }: InstanceRoute): Peers => ({
  other: (name) => {
    const found = other(name);

    return found && { url: found.url, name: found.name };
  },
  named,
  ask: (url, request) => ask(url, LINK_RUN_PATH, request),
  repository: (url, repository) => ask(url, LINK_REPOSITORY_PATH, { repository }),
  exec: (url, request) => ask(url, LINK_RUN_EXEC_PATH, request),
  identity: repositoryIdentity,
});

const stayed = (run: RemoteRun, answer: PeerAnswer) => {
  const { name } = run.instance;

  if (answer.kind === 'away') {
    return answer.unrecognized
      ? `${answer.reason} ${run.title} stays there.`
      : `${name} isn't answering, so ${run.title} stays there.`;
  }

  if (answer.kind === 'refused') return `${name} turned it away, so ${run.title} stays there.`;

  return answer.removed
    ? undefined
    : `${name} needs updating to remove a run, so ${run.title} stays there as a conversation of its own.`;
};

export const releaseRemote = async (
  peers: Peers,
  origin: string,
  runs: readonly StoredRun[],
  remove = false,
) => {
  const released = await Promise.all(
    runs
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
