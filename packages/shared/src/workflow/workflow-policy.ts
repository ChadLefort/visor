import * as z from 'zod/mini';

import type { Stage } from '../chats/ticket';
import { orList } from '../jira/jira-panel';
import { enabledStages, fallbackStageName, findStage, worktreeStages } from './workflow-config';
import type { StageLane, WorkflowConfig, WorkflowStage } from './workflow-config';

export const WorkflowModeSchema = z.enum(['manual', 'auto']);

export type WorkflowMode = z.infer<typeof WorkflowModeSchema>;

export const WORKFLOW_RESTRICTIONS = {
  merge: 'Pull requests are never merged from Visor.',
  defaultPush: 'Never push the default branch.',
  deploy: 'Agents never deploy. The owner deploys from the Deploy tab.',
};

export const movesJiraIn = (workflow: WorkflowConfig, stage: Stage) =>
  findStage(workflow, stage)?.movesJira === true;

export const jiraWaitRestriction = (workflow: WorkflowConfig) => {
  const first = enabledStages(workflow).find((stage) => stage.movesJira);

  if (!first) return 'Agents never change Jira.';

  return first.requiresPullRequest
    ? `Jira changes wait for ${first.name}: move the ticket once the pull request is up.`
    : `Jira changes wait for ${first.name}.`;
};

export const JIRA_ASK =
  'For any other Jira change, ask the owner with `ask`, passing the change as `command`.';

export const jiraMoveRestriction = ({ jira }: WorkflowConfig) =>
  `Only moving a Jira ticket to ${jira.moveTo.length ? orList(jira.moveTo) : 'a status'} is allowed from Visor, with no comment or other change.`;

export const allowsJiraMove = ({ jira: { moveTo } }: WorkflowConfig, to: string) =>
  !moveTo.length || moveTo.some((name) => name.toLowerCase() === to.toLowerCase());

export const jiraHandoff = (
  item: { source: string; stage: Stage; status: string },
  workflow: WorkflowConfig,
) => item.source === 'jira' && movesJiraIn(workflow, item.stage) && item.status !== 'approval';

export const workflowRestrictions = (workflow: WorkflowConfig) =>
  [
    ...Object.values(WORKFLOW_RESTRICTIONS),
    jiraWaitRestriction(workflow),
    ...(enabledStages(workflow).some((stage) => stage.movesJira)
      ? [jiraMoveRestriction(workflow)]
      : []),
    JIRA_ASK,
  ].join(' ');

type StageAction = 'mutate' | 'prepareWorkspace' | 'startChat';

const worktreeNames = (workflow: WorkflowConfig, lane: StageLane) =>
  orList(worktreeStages(workflow, lane).map((stage) => stage.name));

export const stageRefusal = (
  item: { stage: Stage; status: string; lane?: StageLane },
  action: StageAction,
  workflow: WorkflowConfig,
) => {
  const stage = findStage(workflow, item.stage);

  if (stage && !stage.readOnly) return undefined;

  const lane = item.lane ?? 'here';
  const name = stage?.name ?? fallbackStageName(item.stage);
  const writable = worktreeStages(workflow, lane).length > 0;

  if (action === 'prepareWorkspace') {
    return writable
      ? `The worktree is created when ${worktreeNames(workflow, lane)} begins.`
      : 'No stage in this workflow can change files, so it has no worktree.';
  }

  if (action === 'startChat') {
    return writable
      ? `${name} is read-only; start chats once the work reaches ${worktreeNames(workflow, lane)}.`
      : `${name} is read-only, and no stage in this workflow can change files.`;
  }

  if (item.status === 'completed') return undefined;

  return stage
    ? `${name} is read-only. Use read-only commands, or finish the stage first.`
    : `${name} was removed from the workflow, so it is read-only. Report it complete to move on.`;
};

export const stagePolicyInstructions = (stage: WorkflowStage | undefined) =>
  !stage || stage.readOnly
    ? 'This stage is read-only: no file edits, tests, builds, scripts, mutating commands, connected-tab changes, workspace preparation or starting chats. A shell command runs only when Visor knows every command in it only reads; a refusal names the first one it doesn’t and why, so change that one instead of respelling the same thing.'
    : undefined;

const PUSH_HOLD_REFUSALS = {
  push: 'Pushing waits for the owner to review this fix. Summarize what changed, ask whether to push, and push only if their reply says to.',
  startChat:
    'A fix is waiting for the owner to approve its push. Get their reply before starting a chat.',
  nextPart:
    'A fix is waiting for the owner to approve its push. Get their reply before starting the next part.',
} as const;

export const pushHoldRefusal = (
  item: { pushHold?: { pull: string; since: string } } | null | undefined,
  action: keyof typeof PUSH_HOLD_REFUSALS,
) => (item?.pushHold ? PUSH_HOLD_REFUSALS[action] : undefined);
