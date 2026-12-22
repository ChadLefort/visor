import type { WorkStage } from '../github/work-stage';
import { statusStage } from './jira-boards';
import { boardStatusNames, JIRA_END_STAGES } from './jira-panel';
import type { JiraBoard, JiraIssue } from './jira-panel';

const COMPLETED = new Set<WorkStage>(JIRA_END_STAGES);

export const isActiveIssue = (
  issue: Pick<JiraIssue, 'status' | 'statusCategory'>,
  board: JiraBoard,
) => !COMPLETED.has(statusStage(issue.status, board, issue.statusCategory));

export const statusOrder = (board: JiraBoard, status: string) => {
  const statuses = boardStatusNames(board);
  const index = statuses.indexOf(status);

  return index < 0 ? statuses.length : index;
};

export const NO_TICKETS = {
  none: 'Nothing on the board is assigned to you.',
  active: 'No other active tickets.',
} as const;

export const JIRA_DISCONNECTED = {
  title: 'Jira is not connected',
  about:
    'Sign in with the jira CLI and set JIRA_API_TOKEN, then check again. Or continue without Jira.',
} as const;
