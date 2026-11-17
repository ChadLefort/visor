import { randomUUID } from 'node:crypto';

import { type Conversation, type TaskId, type Tx } from '@earendil-works/pi-durable';
import { WorkflowControlError } from '@visor/shared/responses';
import { hasStages, type RunState } from '@visor/shared/types';
import { findStage, workflowLookup } from '@visor/shared/workflow-config';

import { ItemDoc, requireItem, type StoredItem, unlessGone } from '@/server/workflow/documents';
import { itemWorkflow } from '@/server/workflow/item-workflow';
import { leaveStage, stageInstructions } from '@/server/workflow/transitions';

import {
  isMoving,
  noteRuns,
  readStored,
  runCopy,
  SplitDoc,
  type StoredRun,
  withRun,
} from './documents';
import { askRemote, isRemote, releaseRemote } from './remote-runs';
import { orchestratorOf, type SplitDependencies, watchInput } from './split';

const notARun = (name: string, runs: readonly StoredRun[]) =>
  new WorkflowControlError(
    'invalid-request',
    runs.length
      ? `This conversation has no run called ${name}. Its runs: ${runs.map((run) => `"${run.title}" (${run.key})`).join(', ')}.`
      : "This conversation hasn't started any runs.",
  );

// A run by its key or its title, as the agent or the owner names it; by title, the one that carries
// the part on, not one that moved away.
export const findRun = (runs: readonly StoredRun[], name: string) => {
  const wanted = name.trim().toLowerCase();

  return (
    runs.find((run) => run.key === name.trim()) ??
    runs.find((run) => run.title.toLowerCase() === wanted && run.state !== 'moved')
  );
};

const changeRun = (
  dependencies: SplitDependencies,
  conversation: Conversation,
  key: string,
  change: (run: StoredRun, tx: Tx, item: StoredItem) => Promise<void> | void,
) =>
  withRun(dependencies, conversation, key, async (run, { tx, item, split }) => {
    if (!run) throw notARun(key, split.runs);

    await change(run, tx, item);
    noteRuns(item, split.runs);
  });

// A staged run that handed back goes back to its first stage that changes files, to fix its part
// and hand back again; it's told that stage's instructions with the message.
const reopen = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'readSettings' | 'context'>,
  key: string,
) => {
  const conversation = await dependencies.engine().conversationFor(key);
  const workflowOf = workflowLookup(await dependencies.readSettings());

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!hasStages(item) || item.status !== 'completed') return undefined;

    const workflow = itemWorkflow(workflowOf, item);
    const plan = item.stagePlan ?? [item.stage];
    const target = plan.find((id) => findStage(workflow, id)?.readOnly === false) ?? plan[0];

    if (!target) return undefined;

    leaveStage(
      item,
      {
        outcome: 'returned',
        summary: 'The conversation that started this run sent it more work.',
        returnedTo: target,
      },
      target,
    );

    return stageInstructions(target, workflow);
  }, dependencies.context);
};

// Its watcher may be resting until its next look; a new one watches from the message on.
const restWatcher = async (dependencies: SplitDependencies, run: StoredRun) => {
  if (run.watcher)
    await dependencies
      .harness()
      .abortTask(Number(run.watcher) as TaskId, dependencies.context)
      .catch(() => undefined);
};

const markWorking = (dependencies: SplitDependencies, conversation: Conversation, run: StoredRun) =>
  changeRun(dependencies, conversation, run.key, (stored) => {
    // A run that moved meanwhile stays moved.
    if (stored.state === 'moved') return;

    stored.state = 'working';
    delete stored.waiting;
    delete stored.waitingSince;
    delete stored.reported;
    delete stored.watcher;
  });

// Watched again only once the message is in, so it never reads the run as still settled.
const watchAgain = (dependencies: SplitDependencies, conversation: Conversation, run: StoredRun) =>
  changeRun(dependencies, conversation, run.key, async (stored, tx, item) => {
    const watcher = await dependencies.watch(tx, undefined, watchInput(item, stored));

    if (watcher) stored.watcher = watcher;
  });

/** Sends a run here a message, reopening it first when it had handed back. */
export const sendHere = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'readSettings' | 'context'>,
  key: string,
  message: string,
  request: string,
) => {
  const instructions = await reopen(dependencies, key);

  await dependencies
    .engine()
    .message(
      key,
      instructions ? `${message}\n\n${instructions}` : message,
      'followUp',
      `${request}:${randomUUID()}`,
    );
};

// A run on another instance hears it there, which reopens it as it would here.
const sendThere = async (
  dependencies: SplitDependencies,
  key: string,
  run: StoredRun,
  message: string,
) => {
  const answer = isRemote(run)
    ? await askRemote(dependencies.peers, key, run, { action: 'message', message })
    : undefined;

  if (answer && answer.kind !== 'answered')
    throw new WorkflowControlError(
      answer.kind === 'away' ? 'unavailable' : 'invalid-request',
      answer.reason,
    );
};

/**
 * Passes the owner's answer or a steer to a run. A staged run that handed back goes back to work
 * on its part, and every run counts as working again until it reports. One here counts as working
 * before the message goes in, so the stage that started runs can't be reported meanwhile; one on
 * another instance only once that instance took the message.
 */
export const messageRun = async (
  dependencies: SplitDependencies,
  key: string,
  name: string,
  message: string,
) => {
  const { conversation, runs } = await orchestratorOf(dependencies, key);
  const run = findRun(runs, name);

  if (!run) throw notARun(name, runs);

  if (run.state === 'failed')
    throw new WorkflowControlError('stale', `"${run.title}" never started.`);

  // Stopped is the owner's call: only their own message in its conversation brings it back.
  if (run.state === 'stopped')
    throw new WorkflowControlError(
      'stale',
      `"${run.title}" was stopped. Only the owner can bring it back, by writing to it in its own conversation.`,
    );

  await sendToRun(dependencies, key, conversation, run, message);

  return run;
};

/** Sends a run a message wherever it runs, and watches it again from that message on. */
export const sendToRun = async (
  dependencies: SplitDependencies,
  key: string,
  conversation: Conversation,
  run: StoredRun,
  message: string,
) => {
  if (isRemote(run)) await sendThere(dependencies, key, run, message);

  await restWatcher(dependencies, run);
  await markWorking(dependencies, conversation, run);

  if (!isRemote(run)) await sendHere(dependencies, run.key, message, 'message-run');

  await watchAgain(dependencies, conversation, run);
};

/**
 * The one way a move under way ends without the new run taking over: the move goes, along with
 * whatever else `change` does to the run, and the new run it started, if any, stops wherever it
 * is, so nothing runs that no one watches. Read inside the commit, so a new run noted meanwhile is
 * never missed.
 */
export const dropMove = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  key: string,
  run: string,
  change: (stored: StoredRun) => void,
) => {
  let next: StoredRun | undefined;

  await changeRun(dependencies, conversation, run, (stored) => {
    const moving = isMoving(stored) ? stored.move : undefined;

    // A plain copy: the stored one can't be read once the commit is done.
    next = moving?.next && runCopy(moving.next);

    if (moving) delete stored.move;

    change(stored);
  });

  const unanswered = next && (await stopReplacement(dependencies, key, next));

  // Away, its instance may start it yet; the run says so rather than look settled.
  if (unanswered)
    await changeRun(dependencies, conversation, run, (stored) => {
      stored.note = stored.note ? `${stored.note} ${unanswered}` : unanswered;
    });
};

/**
 * Stops the new run a move started, wherever it is, as when the move ends without it or it
 * answers after the move ended. Says so when its instance didn't answer, since it may start yet.
 */
export const stopReplacement = async (
  dependencies: SplitDependencies,
  key: string,
  next: StoredRun,
) => {
  const unanswered = await stopWhereItRuns(dependencies, key, next);

  return unanswered && next.instance
    ? `${next.instance.name} didn't answer, so the new run there may still start.`
    : undefined;
};

/**
 * A split's runs outlive the conversation that started them once it is gone or a chat again: the
 * ones still working stop, having nobody to hand back to, and every one stands on its own, in
 * Needs you and notices like any other work. Its split is cleared.
 */
export const releaseRuns = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'harness' | 'context' | 'peers'>,
  key: string,
  conversation: Conversation,
) => {
  const { split, runs } = await readStored(dependencies, conversation.id);

  await releaseRemote(dependencies.peers, key, runs);

  for (const run of runs) {
    const found =
      !run.instance && (await unlessGone(dependencies.engine().conversationFor(run.key)));

    if (!found) continue;

    if (run.state === 'working') await found.abort(dependencies.context, { background: true });

    await found.commit(async (tx) => {
      const item = await requireItem(tx, found.id);

      if (run.state === 'working') item.status = 'stopped';

      delete item.runOf;
    }, dependencies.context);
  }

  if (runs.length || split?.proposal)
    await conversation.commit(async (tx) => {
      const stored = await tx.doc(SplitDoc, conversation.id);

      stored.runs = [];
      delete stored.proposal;
    }, dependencies.context);
};

/** Stops a run here so it reads as stopped, until the owner writes to it there. */
export const stopHere = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'context'>,
  key: string,
  state: 'stopped' | 'moved' = 'stopped',
) => {
  const engine = dependencies.engine();
  const conversation = await engine.conversationFor(key);

  await engine.stop(key);
  await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    item.status = 'stopped';

    if (item.runOf) item.runOf.state = state;
  }, dependencies.context);
};

/** Keeps a run's own record of where it stands in step with what its orchestrator hears. */
export const noteRunState = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'context'>,
  key: string,
  state: RunState,
) => {
  const conversation = await dependencies.engine().conversationFor(key);

  await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (item.runOf && item.runOf.state !== state) item.runOf.state = state;
  }, dependencies.context);
};

// Stops the run where it works; one on an instance that didn't answer may still run there.
const stopWhereItRuns = async (dependencies: SplitDependencies, key: string, run: StoredRun) => {
  if (isRemote(run)) {
    const answer = await askRemote(dependencies.peers, key, run, { action: 'stop' });

    if (answer.kind === 'away')
      return `${run.instance.name} didn't answer, so it may still be running there; it counts as stopped here.`;

    // A refusal isn't a stop: say why, though it counts as stopped here.
    return answer.kind === 'refused'
      ? `${run.instance.name} didn't stop it: ${answer.reason} It counts as stopped here.`
      : undefined;
  }

  const found = await unlessGone(dependencies.engine().conversationFor(run.key));

  // Gone already is stopped enough.
  if (
    found &&
    (await dependencies.harness().snapshot(ItemDoc, found.id, dependencies.context))?.item
  )
    await stopHere(dependencies, run.key);

  return undefined;
};

/**
 * Stops a run and keeps it stopped: its watcher ends at its next look. It counts as stopped here
 * even when the instance it runs on didn't answer, so the stage that started it isn't held.
 */
export const stopRun = async (dependencies: SplitDependencies, key: string, name: string) => {
  const { conversation, runs } = await orchestratorOf(dependencies, key);
  const run = findRun(runs, name);

  if (!run) throw notARun(name, runs);

  const unanswered = await stopWhereItRuns(dependencies, key, run);

  // A move under way is called off with it, the run getting ready elsewhere included.
  await dropMove(dependencies, conversation, key, run.key, (stored) => {
    stored.state = 'stopped';
    delete stored.waiting;
    delete stored.waitingSince;

    if (unanswered) stored.note = unanswered;
  });

  return { run, ...(unanswered ? { unanswered } : {}) };
};
