import {
  defaultStopsAfter,
  opensPullRequest,
  type SplitLine,
  stopStages,
} from '@visor/shared/orchestration';
import { WorkflowControlError } from '@visor/shared/responses';
import type { WorkflowConfig } from '@visor/shared/workflow-config';

import type { StoredRun } from './documents';

/**
 * Where a chat's run on `workflow` stops: its line's stage, or the workflow's default. One with no
 * project stops after the first stage, the only one work with no repository does. Refuses a stage
 * the workflow doesn't run.
 */
export const stopsAfterOf = (
  workflow: WorkflowConfig,
  line: Pick<SplitLine, 'title' | 'stopsAfter'>,
  project: boolean,
) => {
  const stages = stopStages(workflow);

  if (!project) return stages[0]?.id;

  if (line.stopsAfter && !stages.some((stage) => stage.id === line.stopsAfter))
    throw new WorkflowControlError(
      'invalid-request',
      `"${line.title}" can't stop after ${line.stopsAfter}: its workflow's stages are ${stages.map((stage) => stage.id).join(', ')}.`,
    );

  return line.stopsAfter ?? defaultStopsAfter(workflow);
};

/** The stages a chat's run does: its workflow's own, from the first through the one it stops after. */
export const chatRunPlan = (workflow: WorkflowConfig, stopsAfter: string) => {
  const ids = stopStages(workflow).map((stage) => stage.id);

  return ids.slice(0, ids.indexOf(stopsAfter) + 1);
};

/** Whether a chat's run goes on to open its own pull request. */
export const runPublishes = (workflow: WorkflowConfig, run: Pick<StoredRun, 'stopsAfter'>) =>
  Boolean(run.stopsAfter && opensPullRequest(workflow, run.stopsAfter));

/** What the agent of a chat hears once the owner started runs from it. */
export const chatStartedMessage = (titles: readonly string[], failed: readonly string[]) =>
  [
    `The owner started ${titles.map((title) => `"${title}"`).join(', ')}, each a run in a conversation of its own. This chat stays a chat.`,
    failed.length
      ? `These couldn't start; say so to the owner:\n${failed.map((reason) => `- ${reason}`).join('\n')}`
      : undefined,
    "Each run reports here as it goes, and hands back once it reaches the stage its line stops after. Pass the owner's answers and steers to a run with `message_run`, take one that handed back further with `carry_on_run` when the owner asks, and stop one with `stop_run`; they load with tool_search.",
  ]
    .filter(Boolean)
    .join('\n\n');
