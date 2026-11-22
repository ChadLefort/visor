import { namedStage } from '@visor/shared/jira-boards';
import { boardLanes, type JiraBoard, type JiraStatusCategory } from '@visor/shared/jira-panel';
import type { WorkStage } from '@visor/shared/work-stage';

const CATEGORY_STAGES: Record<JiraStatusCategory, WorkStage> = {
  new: 'new',
  indeterminate: 'building',
  done: 'done',
};

const boardStage = (board: JiraBoard, name: string) =>
  boardLanes(board).find((lane) => lane.name.toLowerCase() === name)?.stage;

// A mapped lane takes its stage; a status off the board or new to it takes the common names, then
// Jira's category, and reads as not started without one.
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
