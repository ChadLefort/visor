import type { WorkStage } from '@visor/shared/github/work-stage';
import { namedStage } from '@visor/shared/jira/jira-boards';
import { boardLanes } from '@visor/shared/jira/jira-panel';
import type { JiraBoard, JiraStatusCategory } from '@visor/shared/jira/jira-panel';

const CATEGORY_STAGES: Record<JiraStatusCategory, WorkStage> = {
  new: 'new',
  indeterminate: 'building',
  done: 'done',
};

const boardStage = (board: JiraBoard, name: string) =>
  boardLanes(board).find((lane) => lane.name.toLowerCase() === name)?.stage;

export const statusStage = (
  status: string,
  board: JiraBoard,
  category?: JiraStatusCategory,
): WorkStage => {
  const name = status.trim().toLowerCase();

  return (
    boardStage(board, name) ?? namedStage(name) ?? (category ? CATEGORY_STAGES[category] : 'new')
  );
};
