import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { WorkflowConfig } from '@visor/shared/workflow/workflow-config';
import {
  JIRA_ASK,
  jiraHandoff,
  jiraMoveRestriction,
  jiraWaitRestriction,
} from '@visor/shared/workflow/workflow-policy';

export const jiraMoveRefusal = (
  item: Pick<Ticket, 'kind' | 'source' | 'stage' | 'status'>,
  workflow: WorkflowConfig,
  to: string,
) => {
  if (!isChat(item) && !jiraHandoff(item, workflow)) {
    return `${jiraWaitRestriction(workflow)} ${JIRA_ASK}`;
  }

  const { moveTo } = workflow.jira;

  return moveTo.length && !moveTo.some((name) => name.toLowerCase() === to.toLowerCase())
    ? `${jiraMoveRestriction(workflow)} ${JIRA_ASK}`
    : undefined;
};
