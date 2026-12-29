import { API_PATHS } from '@visor/shared/api/api-paths';
import { JiraConnectionSchema } from '@visor/shared/jira/jira-boards';
import { JiraIssueSchema } from '@visor/shared/jira/jira-panel';
import {
  isActiveIssue,
  JIRA_DISCONNECTED,
  NO_TICKETS,
  statusOrder,
} from '@visor/shared/jira/my-tickets';
import * as z from 'zod/mini';

import { useDashboardPart } from '../backend/live';
import { useReadQuery } from '../backend/useRead';
import { useJiraBoard } from '../links/useJiraBoard';

const IssuesSchema = z.array(JiraIssueSchema);

export const useMyTickets = () => {
  const board = useJiraBoard();
  const isOn = useDashboardPart(({ jira }) => jira.panel !== false) ?? false;

  const connection = useReadQuery({
    path: API_PATHS.jiraConnection,
    schema: JiraConnectionSchema,
  }).data;

  const issues = useReadQuery({
    path: API_PATHS.jiraBoardIssues,
    schema: IssuesSchema,
    wanted: isOn && connection?.connected === true,
  });

  const tickets = ((connection?.connected && issues.data) || [])
    .filter(({ mine }) => mine)
    .map((issue) => ({ issue, active: isActiveIssue(issue, board) }))
    .toSorted((a, b) => statusOrder(board, a.issue.status) - statusOrder(board, b.issue.status));

  const problem = () => {
    if (connection?.connected === false) {
      return `${JIRA_DISCONNECTED.title}. ${JIRA_DISCONNECTED.about}`;
    }

    if (issues.isError) return 'Jira is unavailable.';

    if (!issues.isSuccess || tickets.some(({ active }) => active)) return undefined;

    return tickets.length ? NO_TICKETS.active : NO_TICKETS.none;
  };

  return { tickets, note: problem() };
};
