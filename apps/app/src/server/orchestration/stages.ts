import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import { findStage, runsStage, type WorkflowConfig } from '@visor/shared/workflow-config';

import type { StoredItem } from '@/server/workflow/documents';

import { SplitDoc, type StoredRun, unsettledRuns } from './documents';

const SPLIT_WAITS =
  "Not recorded: this stage ends when the owner presses Start on the split you proposed with `propose_split`, and Visor moves the work on then. If you haven't proposed it yet, do that; otherwise end your turn.";

/**
 * Why the stage can't be reported yet: the stage that waits for Start ends only when the owner
 * starts the split, and the one that started runs only once none of them works or waits.
 */
export const splitWait = async (
  tx: Tx,
  id: ConversationId,
  item: StoredItem,
  workflow: WorkflowConfig,
) => {
  const kind = findStage(workflow, item.stage)?.kind;

  if (kind === 'split') return SPLIT_WAITS;

  if (kind !== 'runs') return undefined;

  if ((await tx.doc(SplitDoc, id)).proposal)
    return 'Not recorded yet: the parts you proposed wait for the owner to press Start. End your turn.';

  const unsettled = await unsettledRuns(tx, id);

  return unsettled.length
    ? `Not recorded yet: ${unsettled.map((run) => `"${run.title}"`).join(', ')} ${unsettled.length === 1 ? 'is' : 'are'} still working or waiting on the owner. End your turn; each run reports here as it goes. Report this stage once every run has handed back or been stopped.`
    : undefined;
};

// How each run's work stands for the stage that brings it together.
const runLine = (run: StoredRun, repository: string | undefined, combines: boolean) => {
  const title = `"${run.title}"`;

  // Its work goes on in the run that took its place, listed with the rest.
  if (run.state === 'moved')
    return `- ${title} moved to ${run.movedTo?.name ?? 'another instance'}: the run that took it over is the one to combine.`;

  if (run.state === 'stopped' || run.state === 'failed')
    return `- ${title} ${run.state === 'stopped' ? 'was stopped' : 'never started'}: leave it out, and say so in your report.`;

  const branch = run.branch ? ` on the branch \`${run.branch}\`` : ' with no branch';

  if (!combines) return `- ${title} ${run.state === 'handed-back' ? 'handed back' : run.state}.`;

  if (run.project && run.project !== repository)
    return `- ${title} worked in another project, ${run.project},${branch}. It can't be combined here: its branch stays in that project. Say so in your report.`;

  return `- ${title} ${run.state === 'handed-back' ? 'handed back' : run.state}${branch}, in this repository.`;
};

/** How to stack the runs' branches on a branch of its own, named after `key`. */
export const combineGuidance = (key: string) =>
  `Call \`prepare_workspace\` for a branch of your own named \`${key}-\` and a short slug, like \`${key}-combined\`, never a run's branch; a second pass reuses the worktree you already have. A run's branch is checked out in its own worktree and git refuses to check it out in a second one, so build your stack from the runs' commits instead: make each part's stack branch from its run's branch, like \`git branch ${key}-part <run branch>\`, or cherry-pick its commits onto your stack, then stack them with the \`gh-stack\` skill.`;

const REMOTE_CHECKOUT_NOTE =
  "A run on another instance started from that instance's checkout, which may be ahead of or behind this one. Before you say a commit on its branch was never pushed, fetch from the remote and check.";

/**
 * What the stage after the one that started runs needs about them: each run, where its work is,
 * and which can't be brought together here. Work that changes no files gets the runs alone.
 */
const runsNote = (
  runs: readonly StoredRun[],
  item: StoredItem,
  combines: boolean,
  stem = item.key,
) =>
  [
    'The runs, as they stand:',
    ...runs.map((run) => runLine(run, item.sourceRepo, combines)),
    combines ? combineGuidance(stem) : undefined,
    combines && runs.some((run) => run.instance) ? REMOTE_CHECKOUT_NOTE : undefined,
  ]
    .filter(Boolean)
    .join('\n');

const RETURNED_NOTE =
  'You came back to this stage to send work back to the runs. Send each part that needs more work to its run with `message_run`, saying exactly what to change: the run goes back to work on its part and hands back again. This stage waits until every run has handed back; then the stage after it runs again, on the branch and worktree you already have.';

/**
 * What Visor adds to the instructions of the stage split work is in: what the runs handed back,
 * as it enters the stage after the one that started them, and how to send parts back, once it
 * returns to that stage.
 */
export const splitStageNote = (
  runs: readonly StoredRun[],
  item: StoredItem,
  workflow: WorkflowConfig,
  stem?: string,
) => {
  const started = runsStage(workflow);

  if (!item.lane || !started) return undefined;

  const plan = item.stagePlan ?? [];
  const last = item.results.at(-1);

  if (item.stage === started.id)
    return last?.outcome === 'returned' && last.returnedTo === started.id
      ? RETURNED_NOTE
      : undefined;

  if (item.stage !== plan[plan.indexOf(started.id) + 1]) return undefined;

  return runsNote(runs, item, findStage(workflow, item.stage)?.readOnly === false, stem);
};

/** A move's reply with what Visor adds for split work, when the move goes straight on. */
export const withSplitNote = async <Move extends { reply: string; ends: boolean }>(
  tx: Tx,
  id: ConversationId,
  item: StoredItem,
  workflow: WorkflowConfig,
  moved: Move,
): Promise<Move> => {
  if (moved.ends || !item.lane) return moved;

  const split = await tx.doc(SplitDoc, id);
  const note = splitStageNote(split.runs, item, workflow, split.stem);

  return note ? { ...moved, reply: `${moved.reply}\n\n${note}` } : moved;
};
