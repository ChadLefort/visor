import { randomUUID } from 'node:crypto';

import type { Conversation, TaskId, Tx } from '@earendil-works/pi-durable';
import { hasStages } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { findStage, workflowLookup } from '@visor/shared/workflow/workflow-config';

import { plainCopy } from '~/server/database/plain-copy';
import { durableId } from '~/server/runtime/durable-ids';
import { ItemDoc, requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { itemWorkflow } from '~/server/workflow/item-workflow';
import { passedWord } from '~/server/workflow/owners-word';
import type { OwnersMessage } from '~/server/workflow/owners-word';
import { moveItemToStage, stageInstructions } from '~/server/workflow/transitions';

import { noteRuns, SplitDoc } from './documents';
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

export const notARun = (name: string, split?: RunsHere) =>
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

  await dependencies.engine().message(run.key, {
    content: instructions ? `${message}\n\n${instructions}` : message,
    whenBusy: 'steer',
    requestId,
    said: word,
  });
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

  if (run.state === 'stopped') {
    throw new RequestError(
      'stale',
      `"${run.title}" was stopped. Only the owner can bring it back, by writing to it in its own conversation.`,
    );
  }

  await sendToRun(dependencies, key, conversation, run, message, sent);

  return run;
};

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
    next = held && plainCopy(held);

    if (stored.move && !stored.move.done) delete stored.move;

    change(stored);
  });

  const unanswered = next && (await stopReplacement(dependencies, key, next));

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

const stopWhereItRuns = async (dependencies: SplitDependencies, key: string, run: StoredRun) => {
  if (isRemote(run)) {
    const answer = await askRemote(dependencies.peers, key, run, { action: 'stop' });

    if (answer.kind === 'away') {
      if (answer.unrecognized) {
        return `${answer.reason} It may still be running there; it counts as stopped here.`;
      }

      return `${run.instance.name} didn't answer, so it may still be running there; it counts as stopped here.`;
    }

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

  await dropMove(dependencies, conversation, key, run.key, (stored) => {
    if (stored.state === 'working') delete stored.note;

    stored.state = 'stopped';
    delete stored.waiting;
    delete stored.waitingSince;

    if (unanswered) stored.note = unanswered;
  });

  return { run, ...(unanswered ? { unanswered } : {}) };
};
