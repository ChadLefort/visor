import { randomUUID } from 'node:crypto';

import { type Conversation, type TaskId, type Tx } from '@earendil-works/pi-durable';
import { WorkflowControlError } from '@visor/shared/responses';
import { hasStages } from '@visor/shared/types';
import { findStage, workflowLookup } from '@visor/shared/workflow-config';

import { ItemDoc, requireItem, type StoredItem } from '@/server/workflow/documents';
import { stageInstructions } from '@/server/workflow/transitions';

import { noteRunsWaiting, SplitDoc, type StoredRun } from './documents';
import { type SplitDependencies, watchInput } from './split';

const notARun = (name: string, runs: readonly StoredRun[]) =>
  new WorkflowControlError(
    'invalid-request',
    runs.length
      ? `This conversation has no run called ${name}. Its runs: ${runs.map((run) => `"${run.title}" (${run.key})`).join(', ')}.`
      : "This conversation hasn't started any runs.",
  );

// A run by its key or its title, as the agent or the owner names it.
const findRun = (runs: readonly StoredRun[], name: string) => {
  const wanted = name.trim().toLowerCase();

  return runs.find((run) => run.key === name.trim() || run.title.toLowerCase() === wanted);
};

const orchestrator = async (dependencies: SplitDependencies, key: string) => {
  const conversation = await dependencies.engine().conversationFor(key);

  const split = await dependencies
    .harness()
    .snapshot(SplitDoc, conversation.id, dependencies.context);

  return { conversation, runs: split?.runs ?? [] };
};

const changeRun = (
  dependencies: SplitDependencies,
  conversation: Conversation,
  key: string,
  change: (run: StoredRun, tx: Tx, item: StoredItem) => Promise<void> | void,
) =>
  conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);
    const split = await tx.doc(SplitDoc, conversation.id);
    const run = split.runs.find((each) => each.key === key);

    if (!run) throw notARun(key, split.runs);

    await change(run, tx, item);
    noteRunsWaiting(item, split.runs);
  }, dependencies.context);

// A staged run that handed back goes back to its first stage that changes files, to fix its part
// and hand back again; it's told that stage's instructions with the message.
const reopen = async (dependencies: SplitDependencies, key: string) => {
  const conversation = await dependencies.engine().conversationFor(key);
  const workflowOf = workflowLookup(await dependencies.readSettings());

  return conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);

    if (!hasStages(item) || item.status !== 'completed') return undefined;

    const workflow = workflowOf(item.workflow);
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
    item.stage = target;
    item.status = 'running';
    item.updatedAt = now;
    delete item.blocker;

    return stageInstructions(target, workflow);
  }, dependencies.context);
};

/**
 * Passes the owner's answer or a steer to a run. A staged run that handed back goes back to work
 * on its part, and every run counts as working again until it reports.
 */
export const messageRun = async (
  dependencies: SplitDependencies,
  key: string,
  name: string,
  message: string,
) => {
  const { conversation, runs } = await orchestrator(dependencies, key);
  const run = findRun(runs, name);

  if (!run) throw notARun(name, runs);

  if (run.state === 'failed')
    throw new WorkflowControlError('stale', `"${run.title}" never started.`);

  const instructions = await reopen(dependencies, run.key);

  // Its watcher may be resting until its next look; a new one watches from the message on.
  if (run.watcher)
    await dependencies
      .harness()
      .abortTask(Number(run.watcher) as TaskId, dependencies.context)
      .catch(() => undefined);

  // Working before the message goes in, so the stage that started runs can't be reported meanwhile.
  await changeRun(dependencies, conversation, run.key, (stored) => {
    stored.state = 'working';
    delete stored.waiting;
    delete stored.waitingSince;
    delete stored.reported;
    delete stored.watcher;
  });

  await dependencies
    .engine()
    .message(
      run.key,
      instructions ? `${message}\n\n${instructions}` : message,
      'followUp',
      `message-run:${randomUUID()}`,
    );

  // Watched again only once the message is in, so it never reads the run as still settled.
  await changeRun(dependencies, conversation, run.key, async (stored, tx, item) => {
    const watcher = await dependencies.watch(tx, undefined, watchInput(item, stored));

    if (watcher) stored.watcher = watcher;
  });

  return run;
};

/** Stops a run and keeps it stopped: its watcher ends at its next look. */
export const stopRun = async (dependencies: SplitDependencies, key: string, name: string) => {
  const { conversation, runs } = await orchestrator(dependencies, key);
  const run = findRun(runs, name);

  if (!run) throw notARun(name, runs);

  await changeRun(dependencies, conversation, run.key, (stored) => {
    stored.state = 'stopped';
    delete stored.waiting;
    delete stored.waitingSince;
  });

  const id = await dependencies
    .engine()
    .conversationFor(run.key)
    .then((found) => found.id)
    .catch(() => undefined);

  // Gone already is stopped enough.
  if (id && (await dependencies.harness().snapshot(ItemDoc, id, dependencies.context))?.item)
    await dependencies.engine().stop(run.key);

  return run;
};
