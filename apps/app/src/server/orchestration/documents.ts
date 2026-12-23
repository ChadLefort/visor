import type { Context } from '@earendil-works/chord/context';
import { defineDoc } from '@earendil-works/pi-durable';
import type { Conversation, ConversationId, Harness, Tx } from '@earendil-works/pi-durable';
import { machineOf } from '@visor/shared/link/vm-address';
import {
  canCarryOn,
  canCombine,
  laterStages,
  stoppedAfter,
} from '@visor/shared/workflow/orchestration';
import type { Run, Split, SplitLine } from '@visor/shared/workflow/orchestration';
import type { WorkflowOf } from '@visor/shared/workflow/workflow-config';

import { stableKey } from '~/server/chats/chat-key';
import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { BoardDoc, ticketId } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

export type StoredRun = Run & {
  chat?: true;
  provider?: string;
  /** What its branch's name starts with, the split's when it started; else its orchestrator's key. */
  stem?: string;
  brief?: string;
  watcher?: string;
  reported?: string;
  started?: true;
  waitingSince?: string;
  /** The commit at the tip of a branch from another instance that landed here, to land it once. */
  landed?: string;
  attempt?: string;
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
  mode?: 'chat';
}>({
  kind: 'durable.split',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ runs: [], used: [] }),
});

export type PendingStart = {
  repository: string;
  attempt?: string;
  task?: string;
  failed?: string;
  cancelled?: true;
};

export const PeerStartsDoc = defineDoc<{ clones: Record<string, PendingStart> }>({
  kind: 'durable.peer-clones',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({ clones: {} }),
});

export const RUN_REPORT_ENTRY = 'durable.run-report';

export const originId = async (
  dependencies: { harness: () => Harness; root: () => Conversation; context: Context },
  origin: string,
) =>
  ticketId(
    await dependencies.harness().snapshot(BoardDoc, dependencies.root().id, dependencies.context),
    origin,
  );

const UNSETTLED_STATES: ReadonlySet<Run['state']> = new Set(['working', 'waiting']);

// Copies that hold none of a commit's own document objects, which can't be cloned. A model is the
// only object either has inside it.
const lineCopy = (line: SplitLine): SplitLine => ({
  ...line,
  ...(line.model ? { model: { ...line.model } } : {}),
});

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

const withCarryOn = (run: Run, workflowOf: WorkflowOf): Run => {
  const stopped = stoppedAfter(run);

  if (!canCarryOn(run) || !stopped) return run;

  const carryOn = laterStages(workflowOf(run.workflow), stopped).map(({ id, name }) => ({
    id,
    name,
  }));

  return { ...run, carryOn };
};

const combinableRuns = (runs: readonly Run[]) => {
  const ready = runs.filter(canCombine);

  const first = ready.find(
    (run) => ready.filter((other) => other.project === run.project).length > 1,
  );

  return first ? ready.filter((run) => run.project === first.project).map((run) => run.key) : [];
};

export const publicSplit = (
  split: { proposal?: { lines: SplitLine[] }; runs: StoredRun[]; mode?: 'chat' },
  workflowOf: WorkflowOf,
): Split | undefined => {
  if (!split.proposal && !split.runs.length) {
    return undefined;
  }

  const combinable = combinableRuns(split.runs);

  return {
    mode: split.mode ?? 'orchestrator',
    ...(split.proposal ? { proposal: { lines: split.proposal.lines.map(lineCopy) } } : {}),
    ...(combinable.length ? { combinable } : {}),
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
      }) => withCarryOn(runCopy(run), workflowOf),
    ),
  };
};

const runRow = (run: StoredRun) => ({
  key: run.key,
  ...(run.instance ? { instance: { ...run.instance } } : {}),
});

export const noteRuns = (item: StoredItem, runs: readonly StoredRun[]) => {
  const waiting = runs.filter((run) => run.state === 'waiting');
  const remote = runs.filter(({ instance }) => instance && machineOf(instance.url));

  if (waiting.length) {
    item.runsWaiting = waiting.map((run) => ({
      ...runRow(run),
      summary: run.title,
      kind: run.waiting ?? 'question',
      ...(run.waitingSince ? { since: run.waitingSince } : {}),
    }));
  } else {
    delete item.runsWaiting;
  }

  if (remote.length) {
    item.runs = remote.map((run) => ({
      ...runRow(run),
      title: run.title,
      state: run.state,
      ...(run.waiting ? { waiting: run.waiting } : {}),
      ...(run.provider ? { provider: run.provider } : {}),
    }));
  } else {
    delete item.runs;
  }
};

export const unsettledRuns = async (tx: Tx, id: ConversationId) =>
  (await tx.doc(SplitDoc, id)).runs.filter((run) => UNSETTLED_STATES.has(run.state));

/**
 * The key a line's run has, the same on every Start, shaped like the keys the app makes so it
 * opens where they do: `task-` for staged work and `chat-` for a chat.
 */
export const runKey = (orchestrator: string, line: string, chat: boolean) =>
  stableKey(chat ? 'chat' : 'task', [orchestrator, line]);
