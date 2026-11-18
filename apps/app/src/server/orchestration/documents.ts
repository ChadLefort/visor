import { createHash } from 'node:crypto';

import { type ConversationId, defineDoc, type Tx } from '@earendil-works/pi-durable';
import type { Run, Split, SplitLine } from '@visor/shared/orchestration';

import { LATEST_DOC_OPTIONS } from '@/server/database/document-options';
import type { StoredItem } from '@/server/workflow/documents';

/**
 * A run as the conversation that started it keeps it: what the owner sees, whether it's a plain
 * chat, its brief for a Start that has to try it again, its watcher's task, and the state its last
 * report was for, so the same one never goes twice.
 */
export type StoredRun = Run & {
  chat?: true;
  /** The provider of the model it runs on, as its instance last said, for its row elsewhere. */
  provider?: string;
  /** What its branch's name starts with, the split's when it started; else its orchestrator's key. */
  stem?: string;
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
  /** A Carry on under way: the stage it goes on to and the one it goes on from, for a retry. */
  carrying?: { stage: string; next: string };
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

/**
 * A conversation's split, on its own conversation: the lines waiting for the owner's Start, and the
 * runs it started. `used` holds every line id it has had, so a later line never takes the key of a
 * run it already started.
 */
export const SplitDoc = defineDoc<{
  proposal?: { lines: SplitLine[] };
  runs: StoredRun[];
  used: string[];
  /**
   * What its branches' names start with, set once when its first runs start, so a rename doesn't
   * change them. A split started before it had one names them by its key.
   */
  stem?: string;
  /** Set on a chat's split, which starts runs and stays a chat; unset goes the split lane's way. */
  mode?: 'chat';
}>({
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
  ...(run.carrying ? { carrying: { ...run.carrying } } : {}),
  ...(run.move
    ? { move: { ...run.move, ...(run.move.next ? { next: runCopy(run.move.next) } : {}) } }
    : {}),
});

/** A plain copy of a split, for what the owner sees. */
export const publicSplit = (split: {
  proposal?: { lines: SplitLine[] };
  runs: StoredRun[];
  mode?: 'chat';
}): Split | undefined => {
  if (!split.proposal && !split.runs.length) return undefined;

  return {
    mode: split.mode ?? 'orchestrator',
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
        carrying: _carrying,
        provider: _provider,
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
      ...(run.provider ? { provider: run.provider } : {}),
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
