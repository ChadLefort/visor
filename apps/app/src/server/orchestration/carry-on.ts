import { laterStages, opensPullRequest, stopName } from '@visor/shared/orchestration';
import { WorkflowControlError } from '@visor/shared/responses';
import { findStage, type WorkflowConfig, workflowLookup } from '@visor/shared/workflow-config';

import { requireItem } from '@/server/workflow/documents';
import { stageInstructions, withCouncilLine } from '@/server/workflow/transitions';

import { chatRunPlan } from './chat-runs';
import type { StoredRun } from './documents';
import { changeRun, requireRun, sendToRun } from './runs';
import type { SplitDependencies } from './split';

const invalid = (message: string) => new WorkflowControlError('invalid-request', message);

// Only a chat's run on a workflow here that handed back carries on, or one whose Carry on to the
// same stage stopped partway, which a retry finishes.
const carryOnRefusal = (run: StoredRun, stage: string) => {
  if (run.instance)
    return `"${run.title}" runs on ${run.instance.name}, which carries runs on only from there.`;

  if (!run.stopsAfter) return `"${run.title}" has no stage to stop after, so it can't carry on.`;

  return run.state === 'handed-back' || run.carrying?.stage === stage
    ? undefined
    : `"${run.title}" hasn't handed back.`;
};

// The stage after the one it stopped at, refusing a stage that isn't later in its workflow.
const nextStage = (workflow: WorkflowConfig, run: StoredRun, stopped: string, stage: string) => {
  const later = laterStages(workflow, stopped);

  if (!later.some((each) => each.id === stage))
    throw invalid(
      later.length
        ? `"${run.title}" stopped after ${stopName(workflow, stopped)}, so it carries on to one of ${later.map((each) => each.id).join(', ')}.`
        : `"${run.title}" stopped after its workflow's last stage, so there's nothing to carry on to.`,
    );

  return later[0]?.id ?? stage;
};

// The run's own conversation goes on from `next` through `stage`, as its plan now says, unless an
// earlier try already sent it on. Gives the conversation, whose `next` stage begins.
const resume = async (
  dependencies: SplitDependencies,
  run: StoredRun,
  plan: string[],
  next: string,
) => {
  const conversation = await dependencies.engine().conversationFor(run.key);

  await conversation.commit(async (tx) => {
    const item = await requireItem(tx, conversation.id);
    const resumed = item.stage === next && item.stagePlan?.join() === plan.join();

    if (resumed && item.status === 'running') return;

    if (item.status !== 'completed')
      throw new WorkflowControlError('stale', 'It is working again.');

    item.stagePlan = [...plan];
    item.stageOutline = [...plan];
    item.stage = next;
    item.status = 'running';
    item.updatedAt = new Date().toISOString();
    delete item.blocker;
  }, dependencies.context);

  return conversation.id;
};

const PUBLISHES_NOW =
  'Your part now goes on through publishing: when you reach a stage that opens a pull request, open your own for your part as that stage says. This replaces the rule that you never publish.';

const carryOnMessage = (workflow: WorkflowConfig, stage: string, next: string) =>
  [
    `The owner wants your part taken further: carry on through ${stopName(workflow, stage)}, from the ${stopName(workflow, next)} stage, on the branch and worktree you already have. Reporting ${stopName(workflow, stage)} hands your work back again.`,
    opensPullRequest(workflow, stage) ? PUBLISHES_NOW : undefined,
    stageInstructions(next, workflow),
  ]
    .filter(Boolean)
    .join('\n\n');

/**
 * Takes a chat's run that handed back further: from the stage after the one it stopped at, in the
 * same conversation and worktree, until it hands back again after `stage`.
 */
export const carryOnRun = async (
  dependencies: SplitDependencies,
  key: string,
  name: string,
  stage: string,
) => {
  const { conversation, run } = await requireRun(dependencies, key, name);
  const refused = carryOnRefusal(run, stage);

  if (refused) throw new WorkflowControlError('stale', refused);

  const workflow = workflowLookup(await dependencies.readSettings())(run.workflow);

  const next =
    run.carrying?.next ?? nextStage(workflow, run, run.stoppedAt ?? run.stopsAfter ?? '', stage);

  // Noted first, so a retry after any step below goes on from the same stage.
  await changeRun(dependencies, conversation, run.key, (stored) => {
    stored.carrying = { stage, next };
  });

  const resumed = await resume(dependencies, run, chatRunPlan(workflow, stage), next);
  // The stage it carries on from puts up the council it names, as any stage that begins does.
  const line = await dependencies.engine().stageCouncil(resumed, findStage(workflow, next));

  await changeRun(dependencies, conversation, run.key, (stored) => {
    stored.stopsAfter = stage;
  });
  await sendToRun(
    dependencies,
    key,
    conversation,
    run,
    withCouncilLine(carryOnMessage(workflow, stage, next), line),
    `carry-on:${run.key}:${stage}`,
  );
  await changeRun(dependencies, conversation, run.key, (stored) => {
    delete stored.carrying;
  });

  return run;
};
