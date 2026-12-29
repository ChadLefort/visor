import { MAX_JIRA_TEXT } from '@visor/shared/jira/jira-panel';
import { RequestError } from '@visor/shared/responses';

import type { JiraView } from '~/server/jira/board-reads';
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
  const moves = await jira.transitions(issue);
  const move = moves.find(({ status }) => status.toLowerCase() === to.toLowerCase());

  if (!move) {
    throw new RequestError(
      'invalid-request',
      `Jira can’t move ${issue} there. It can move to: ${moves.map(({ status }) => status).join(', ')}.`,
    );
  }

  await jira.transition(issue, move.id);

  return { status: move.status.slice(0, LONGEST_NAME) };
};
