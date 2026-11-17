import { createHash } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import {
  type Conversation,
  type ConversationId,
  defineDoc,
  type Harness,
  type Tx,
} from '@earendil-works/pi-durable';
import type { Run, Split, SplitLine } from '@visor/shared/orchestration';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import { ItemDoc, requireItem, type StoredItem } from '@/server/workflow/documents';

/**
 * A run as the conversation that started it keeps it: what the owner sees, whether it's a plain
 * chat, its brief for a Start that has to try it again, its watcher's task, and the state its last
 * report was for, so the same one never goes twice.
 */
export type StoredRun = Run & {
  chat?: true;
  brief?: string;
  watcher?: string;
  reported?: string;
  /** Set once the agent heard its run started, so a retried Start leaves it be. */
  started?: true;
  /** When its current wait on the owner began. */
  waitingSince?: string;
  /** The commit at the tip of a branch from another instance that landed here, to land it once. */
  landed?: string;
  /** This try at starting it on another instance, sent with every request about it there. */
  attempt?: string;
  /**
   * Its move to another instance: where to, the line its new run takes, the branch that carries its
   * work, which the instance it moves to may fetch, and the owner's or agent's note for the brief.
   * `token` names the message asking it to wrap up; `next` is the run taking its place while that
   * one gets ready on the other instance, before it counts as moved.
   */
  move?: {
    url: string;
    name: string;
    line: string;
    token: string;
    branch?: string;
    note?: string;
    next?: StoredRun;
    /** Since when the instance it moves to hasn't answered at all, to give up after a while. */
    silentSince?: number;
    done?: true;
  };
};

/** A move to another instance still under way: not done, nor called off. */
export type Moving = StoredRun & { move: NonNullable<StoredRun['move']> };

export const isMoving = (run: StoredRun | undefined): run is Moving =>
  Boolean(run?.move && !run.move.done);

/**
 * A conversation's split, on its own conversation: the lines waiting for the owner's Start, and the
 * runs it started. `used` holds every line id it has had, so a later line never takes the key of a
 * run it already started.
 */
type StoredSplit = {
  proposal?: { lines: SplitLine[] };
  runs: StoredRun[];
  used: string[];
};

export const SplitDoc = defineDoc<StoredSplit>({
  kind: 'durable.split',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ runs: [], used: [] }),
});

/** How a run's report shows in the conversation that started it, as a subagent's report does. */
export const RUN_REPORT_ENTRY = 'durable.run-report';

/** The run states that keep the stage that started runs from being reported. */
const UNSETTLED_STATES: readonly Run['state'][] = ['working', 'waiting'];

// Copies that hold none of a commit's own document objects, which can't be cloned. A model is the
// only object either has inside it.
const lineCopy = (line: SplitLine): SplitLine => ({
  ...line,
  ...(line.model ? { model: { ...line.model } } : {}),
});

/** A plain copy of a run, outside the commit it was read in. */
export const runCopy = (run: StoredRun): StoredRun => ({
  ...run,
  ...(run.model ? { model: { ...run.model } } : {}),
  ...(run.instance ? { instance: { ...run.instance } } : {}),
  ...(run.movedTo ? { movedTo: { ...run.movedTo } } : {}),
  ...(run.move
    ? { move: { ...run.move, ...(run.move.next ? { next: runCopy(run.move.next) } : {}) } }
    : {}),
});

/** A plain copy of a split, for what the owner sees. */
export const publicSplit = (split: {
  proposal?: { lines: SplitLine[] };
  runs: StoredRun[];
}): Split | undefined => {
  if (!split.proposal && !split.runs.length) return undefined;

  return {
    ...(split.proposal ? { proposal: { lines: split.proposal.lines.map(lineCopy) } } : {}),
    runs: split.runs.map(
      ({
        chat: _chat,
        brief: _brief,
        watcher: _watcher,
        reported: _reported,
        started: _started,
        waitingSince: _waitingSince,
        landed: _landed,
        move: _move,
        attempt: _attempt,
        ...run
      }) => runCopy(run),
    ),
  };
};

// A run as lists show it; a run on another instance opens there by its key on that instance.
const runRow = (run: StoredRun) => ({
  key: run.key,
  ...(run.instance ? { instance: { ...run.instance } } : {}),
});

/**
 * Notes on the conversation that started them the runs that wait on the owner, which it stands in
 * for wherever work that needs the owner shows, and its runs on other instances, which no list
 * here has as tickets of their own.
 */
export const noteRuns = (item: StoredItem, runs: readonly StoredRun[]) => {
  const waiting = runs.filter((run) => run.state === 'waiting');
  const remote = runs.filter((run) => run.instance);

  if (waiting.length)
    item.runsWaiting = waiting.map((run) => ({
      ...runRow(run),
      summary: run.title,
      kind: run.waiting ?? 'question',
      ...(run.waitingSince ? { since: run.waitingSince } : {}),
    }));
  else delete item.runsWaiting;

  if (remote.length)
    item.runs = remote.map((run) => ({
      ...runRow(run),
      title: run.title,
      state: run.state,
      ...(run.waiting ? { waiting: run.waiting } : {}),
    }));
  else delete item.runs;
};

/** The split's runs that keep the stage that started them going, by title. */
export const unsettledRuns = async (tx: Tx, id: ConversationId) =>
  (await tx.doc(SplitDoc, id)).runs.filter((run) => UNSETTLED_STATES.includes(run.state));

/**
 * The key a line's run has, the same on every Start, shaped like the keys the app makes so it
 * opens where they do: `task-` for staged work and `chat-` for a chat.
 */
export const runKey = (orchestrator: string, line: string, chat: boolean) => {
  const hash = createHash('sha256')
    .update(JSON.stringify([orchestrator, line]))
    .digest();

  hash[6] = (hash.readUInt8(6) & 0x0f) | 0x40;
  hash[8] = (hash.readUInt8(8) & 0x3f) | 0x80;

  const id = hash.subarray(0, 16).toString('hex');

  return `${chat ? 'chat' : 'task'}-${id.slice(0, 8)}-${id.slice(8, 12)}-${id.slice(12, 16)}-${id.slice(16, 20)}-${id.slice(20)}`;
};

type Reading = { harness: () => Harness; context: Context };

/** A conversation's item and split as last committed, read without a commit. */
export const readStored = async ({ harness, context }: Reading, id: ConversationId) => {
  const item = (await harness().snapshot(ItemDoc, id, context))?.item;
  const split = await harness().snapshot(SplitDoc, id, context);

  return { item, split, runs: split?.runs ?? [] };
};

type RunCommit = { tx: Tx; item: StoredItem; split: StoredSplit };

/** Changes a run of the conversation's split, or what `change` makes of one it hasn't got. */
export const withRun = <T>(
  { context }: { context: Context },
  conversation: Conversation,
  key: string,
  change: (run: StoredRun | undefined, commit: RunCommit) => T | Promise<T>,
) =>
  conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);

    return change(
      split.runs.find((each) => each.key === key),
      { tx, item, split },
    );
  }, context);

/** Changes a run's move while it is under way; once it ended or was called off, nothing changes. */
export const changeMove = <T>(
  dependencies: { context: Context },
  conversation: Conversation,
  key: string,
  change: (run: Moving, commit: RunCommit) => T | Promise<T>,
) =>
  withRun(dependencies, conversation, key, (run, commit) =>
    isMoving(run) ? change(run, commit) : undefined,
  );
