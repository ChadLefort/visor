import { WorkflowControlError } from '@visor/shared/responses';
import {
  defaultStopsAfter,
  opensPullRequest,
  stopStages,
} from '@visor/shared/workflow/orchestration';
import type { SplitLine } from '@visor/shared/workflow/orchestration';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';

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

  if (line.stopsAfter && !stages.some((stage) => stage.id === line.stopsAfter)) {
    throw new WorkflowControlError(
      'invalid-request',
      `"${line.title}" can't stop after ${line.stopsAfter}: its workflow's stages are ${stages.map((stage) => stage.id).join(', ')}.`,
    );
  }

  return line.stopsAfter ?? defaultStopsAfter(workflow);
};

export const chatRunPlan = (workflow: WorkflowConfig, stopsAfter: string) => {
  const ids = stopStages(workflow).map((stage) => stage.id);

  return ids.slice(0, ids.indexOf(stopsAfter) + 1);
};

export const runPublishes = (workflow: WorkflowConfig, run: Pick<StoredRun, 'stopsAfter'>) =>
  Boolean(run.stopsAfter && opensPullRequest(workflow, run.stopsAfter));

export const chatStartedMessage = (titles: readonly string[], failed: readonly string[]) =>
  [
    `The owner started ${titles.map((title) => `"${title}"`).join(', ')}, each a run in a conversation of its own. This chat stays a chat.`,
    failed.length
      ? `These couldn't start; say so to the owner:\n${failed.map((reason) => `- ${reason}`).join('\n')}`
      : undefined,
    "Each run reports here as it goes, and hands back once it reaches the stage its line stops after. Pass the owner's answers and steers to a run by calling `run` with `message`, take one that handed back further with `continue` when the owner asks, and stop one with `stop`; `run` loads with tool_search.",
  ]
    .filter(Boolean)
    .join('\n\n');
