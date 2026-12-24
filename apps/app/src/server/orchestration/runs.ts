import { randomUUID } from 'node:crypto';

import type { Conversation, TaskId, Tx } from '@earendil-works/pi-durable';
import { hasStages } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { findStage, workflowLookup } from '@visor/shared/workflow/workflow-config';

import { durableId } from '~/server/runtime/durable-ids';
import { ItemDoc, requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { itemWorkflow } from '~/server/workflow/item-workflow';
import { passedWord } from '~/server/workflow/owners-word';
import type { OwnersMessage } from '~/server/workflow/owners-word';
import { moveItemToStage, stageInstructions } from '~/server/workflow/transitions';

import { noteRuns, runCopy, SplitDoc } from './documents';
import type { StoredRun } from './documents';
import { askRemote, isRemote } from './remote-runs';
import { orchestratorOf, watchInput } from './split';
import type { SplitDependencies } from './split';

type RunsHere = { runs?: readonly StoredRun[]; proposal?: { lines: readonly unknown[] } };

const runsHere = ({ runs = [], proposal }: RunsHere = {}) => {
  if (runs.length) {
    return `Its runs: ${runs.map((run) => `"${run.title}" (${run.key})`).join(', ')}.`;
  }

  return proposal
    ? 'Its split still waits for the owner to press Start.'
    : "It hasn't started any runs.";
};

const notARun = (name: string, split?: RunsHere) =>
  new RequestError(
    'invalid-request',
    `This conversation has no run called ${name}. ${runsHere(split)}`,
  );

export const findRun = (runs: readonly StoredRun[], name: string) => {
  const wanted = name.trim().toLowerCase();

  return (
    runs.find((run) => run.key === name.trim()) ??
    runs.find((run) => run.title.toLowerCase() === wanted && run.state !== 'moved')
  );
};

export const requireRun = async (dependencies: SplitDependencies, key: string, name: string) => {
  const { conversation, split } = await orchestratorOf(dependencies, key);
  const runs = split?.runs ?? [];
  const run = findRun(runs, name);

  if (!run) throw notARun(name, split);

  return { conversation, run };
};

export const changeRun = (
  dependencies: SplitDependencies,
  conversation: Conversation,
  key: string,
  change: (run: StoredRun, tx: Tx, item: StoredItem) => Promise<void> | void,
) =>
  conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);
    const run = split.runs.find((each) => each.key === key);

    if (!run) throw notARun(key, split);

    await change(run, tx, item);
    noteRuns(item, split.runs);
  }, dependencies.context);

// A staged run that handed back goes back to its first stage that changes files, to fix its part
// and hand back again; it's told that stage's instructions with the message, and what the council
// that stage names adds.
export const reopen = async (
  dependencies: Pick<SplitDependencies, 'engine' | 'readSettings' | 'context'>,
  key: string,
) => {
  const engine = dependencies.engine();
  const conversation = await engine.conversationFor(key);
  const workflowOf = workflowLookup(await dependencies.readSettings());

  const reopened = await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!hasStages(item) || item.status !== 'completed') return undefined;

    const workflow = itemWorkflow(workflowOf, item);
    const plan = item.stagePlan ?? [item.stage];
    const target = plan.find((id) => findStage(workflow, id)?.readOnly === false) ?? plan[0];

    if (!target) return undefined;

    const now = new Date().toISOString();

    item.results.push({
      stage: item.stage,
      outcome: 'returned',
      summary: 'The conversation that started this run sent it more work.',
      recordedAt: now,
      returnedTo: target,
    });
    moveItemToStage(item, target, now);

    return {
      instructions: stageInstructions(target, workflow),
      stage: findStage(workflow, target),
    };
  }, dependencies.context);

  return reopened && engine.beginStage(conversation.id, reopened.stage, reopened.instructions);
};

// Its watcher may be resting until its next look; a new one watches from the message on.
const restWatcher = async (
  dependencies: SplitDependencies,
  conversation: Conversation,
  run: StoredRun,
) => {
  let watcher: string | undefined;

  await changeRun(dependencies, conversation, run.key, (stored) => {
    watcher = stored.watcher;
    delete stored.watcher;
  });

  if (watcher) {
    await dependencies
      .harness()
      .abortTask(durableId<TaskId>(Number(watcher)), dependencies.context)
      .catch(() => undefined);
  }
};

const markWorking = (dependencies: SplitDependencies, conversation: Conversation, run: StoredRun) =>
  changeRun(dependencies, conversation, run.key, (stored) => {
    if (stored.state === 'moved') return;

    stored.state = 'working';
    delete stored.waiting;
    delete stored.waitingSince;
    delete stored.reported;
    delete stored.stoppedAt;
  });

// Watched again only once the message is in, so it never reads the run as still settled.
const watchAgain = (dependencies: SplitDependencies, conversation: Conversation, run: StoredRun) =>
  changeRun(dependencies, conversation, run.key, async (stored, tx, item) => {
    stored.watcher ??= await dependencies.watch(tx, undefined, watchInput(item, stored));
  });

const sendHere = async (
  dependencies: SplitDependencies,
  run: StoredRun,
  message: string,
  requestId: string,
  word?: OwnersMessage,
) => {
  const instructions = await reopen(dependencies, run.key);

  await dependencies
    .engine()
    .message(
      run.key,
      instructions ? `${message}\n\n${instructions}` : message,
      'steer',
      requestId,
      undefined,
      undefined,
      word,
    );
};

const sendThere = async (
  dependencies: SplitDependencies,
  key: string,
  run: StoredRun,
  message: string,
  { requestId, word }: { requestId?: string | undefined; word?: OwnersMessage | undefined },
) => {
  const answer = isRemote(run)
    ? await askRemote(dependencies.peers, key, run, {
        action: 'message',
        id: requestId ?? randomUUID(),
        message,
        ...(word ? { word: passedWord(word) } : {}),
      })
    : undefined;

  if (answer && answer.kind !== 'answered') {
    throw new RequestError(
      answer.kind === 'away' ? 'unavailable' : 'invalid-request',
      answer.reason,
    );
  }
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
  sent: { requestId: string; word?: OwnersMessage | undefined },
) => {
  const { conversation, run } = await requireRun(dependencies, key, name);

  if (run.state === 'failed') {
    throw new RequestError('stale', `"${run.title}" never started.`);
  }

  // Stopped is the owner's call: only their own message in its conversation brings it back.
  if (run.state === 'stopped') {
    throw new RequestError(
      'stale',
      `"${run.title}" was stopped. Only the owner can bring it back, by writing to it in its own conversation.`,
    );
  }

  await sendToRun(dependencies, key, conversation, run, message, sent);

  return run;
};

/**
 * Sends a run a message wherever it runs, and watches it again from that message on. A message
 * here that a retry sends again names itself the same by `requestId`, so it goes in once.
 */
export const sendToRun = async (
  dependencies: SplitDependencies,
  key: string,
  conversation: Conversation,
  run: StoredRun,
  message: string,
  { requestId, word }: { requestId?: string; word?: OwnersMessage | undefined } = {},
) => {
  await dependencies.sending.during(run.key, async () => {
    if (isRemote(run)) await sendThere(dependencies, key, run, message, { requestId, word });

    await restWatcher(dependencies, conversation, run);
  });

  await markWorking(dependencies, conversation, run);

  if (!isRemote(run)) {
    await sendHere(dependencies, run, message, requestId ?? `message-run:${randomUUID()}`, word);
  }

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
    const held = stored.move && !stored.move.done ? stored.move.next : undefined;

    // A plain copy: the stored one can't be read once the commit is done.
    next = held && runCopy(held);

    if (stored.move && !stored.move.done) delete stored.move;

    change(stored);
  });

  const unanswered = next && (await stopReplacement(dependencies, key, next));

  // Away, its instance may start it yet; the run says so rather than look settled.
  if (unanswered) {
    await changeRun(dependencies, conversation, run, (stored) => {
      stored.note = stored.note ? `${stored.note} ${unanswered}` : unanswered;
    });
  }
};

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

// Stops the run where it works; one on an instance that didn't answer may still run there.
const stopWhereItRuns = async (dependencies: SplitDependencies, key: string, run: StoredRun) => {
  if (isRemote(run)) {
    const answer = await askRemote(dependencies.peers, key, run, { action: 'stop' });

    if (answer.kind === 'away') {
      return `${run.instance.name} didn't answer, so it may still be running there; it counts as stopped here.`;
    }

    // A refusal isn't a stop: say why, though it counts as stopped here.
    return answer.kind === 'refused'
      ? `${run.instance.name} didn't stop it: ${answer.reason} It counts as stopped here.`
      : undefined;
  }

  const id = await dependencies
    .engine()
    .conversationFor(run.key)
    .then((found) => found.id)
    .catch(() => undefined);

  if (id && (await dependencies.harness().snapshot(ItemDoc, id, dependencies.context))?.item) {
    await stopHere(dependencies, run.key);
  }

  return undefined;
};

export const stopRun = async (dependencies: SplitDependencies, key: string, name: string) => {
  const { conversation, run } = await requireRun(dependencies, key, name);

  const unanswered = await stopWhereItRuns(dependencies, key, run);

  // A move under way is called off with it, the run getting ready elsewhere included.
  await dropMove(dependencies, conversation, key, run.key, (stored) => {
    if (stored.state === 'working') delete stored.note;

    stored.state = 'stopped';
    delete stored.waiting;
    delete stored.waitingSince;

    if (unanswered) stored.note = unanswered;
  });

  return { run, ...(unanswered ? { unanswered } : {}) };
};
