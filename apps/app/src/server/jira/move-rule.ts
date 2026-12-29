import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { enabledStages } from '@visor/shared/workflow/workflow-config';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';
import {
  allowsJiraMove,
  jiraHandoff,
  jiraMoveRestriction,
  jiraWaitRestriction,
} from '@visor/shared/workflow/workflow-policy';

export const NO_JIRA_SANDBOXED = "This chat runs sandboxed, so it can't use Jira.";

export const ONLY_PRIMARY_MOVES =
  'Only the primary moves tickets. Say in your answer what to move.';

export const jiraMoveRefusal = (
  item: Pick<Ticket, 'kind' | 'source' | 'stage' | 'status'>,
  workflow: WorkflowConfig,
  to: string,
) => {
  const moves = isChat(item)
    ? enabledStages(workflow).some((stage) => stage.movesJira)
    : jiraHandoff(item, workflow);

  if (!moves) {
    return jiraWaitRestriction(workflow);
  }

  return allowsJiraMove(workflow, to) ? undefined : jiraMoveRestriction(workflow);
};
