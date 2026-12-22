import { JiraConnectionSchema } from '@visor/shared/jira/jira-boards';
import {
  DEFAULT_JIRA_BOARD,
  JiraBoardSchema,
  JiraIssueSchema,
} from '@visor/shared/jira/jira-panel';
import {
  isActiveIssue,
  JIRA_DISCONNECTED,
  NO_TICKETS,
  statusOrder,
} from '@visor/shared/jira/my-tickets';
import * as z from 'zod/mini';

import { useDashboardPart } from '../backend/live';
import { useRead, useReadQuery } from '../backend/useRead';

const BoardSettingsSchema = z.object({
  settings: z.object({ jiraBoard: JiraBoardSchema }),
});

const IssuesSchema = z.array(JiraIssueSchema);

export const useJiraBoard = () =>
  useRead({ name: 'jira-board', path: '/api/settings', schema: BoardSettingsSchema, wanted: true })
    ?.settings.jiraBoard ?? DEFAULT_JIRA_BOARD;

export const useMyTickets = () => {
  const board = useJiraBoard();
  const isOn = useDashboardPart(({ jira }) => jira.panel !== false) ?? false;

  const connection = useReadQuery({
    name: 'jira-connection',
    path: '/api/jira/connection',
    schema: JiraConnectionSchema,
    wanted: true,
  }).data;

  const issues = useReadQuery({
    name: 'jira-issues',
    path: '/api/jira/issues/board',
    schema: IssuesSchema,
    wanted: isOn && connection?.connected === true,
  });

  const tickets = (issues.data ?? [])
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
