import { MAX_JIRA_TEXT } from '@visor/shared/jira/jira-panel';

import type { JiraView } from '~/server/jira/board-reads';
import { moveIssue } from '~/server/jira/changes';
import type { TicketAnswer, TicketAskOf } from '~/server/vm-tickets/ticket-asks';

const LONGEST_NAME = 300;

export const readTicketIssue = async (
  jira: Pick<JiraView, 'issue'>,
  { issue }: TicketAskOf<'issue'>,
): Promise<TicketAnswer<'issue'>> => {
  const { summary, status, description } = await jira.issue(issue);

  return {
    summary: summary.slice(0, LONGEST_NAME) || issue,
    status: status.slice(0, LONGEST_NAME) || 'Unknown',
    description: description.slice(0, MAX_JIRA_TEXT),
  };
};

export const moveTicketIssue = async (
  jira: Pick<JiraView, 'transitions' | 'transition'>,
  { issue, to }: TicketAskOf<'move'>,
): Promise<TicketAnswer<'move'>> => {
  const status = await moveIssue(jira, issue, to);

  return { status: status.slice(0, LONGEST_NAME) };
};
