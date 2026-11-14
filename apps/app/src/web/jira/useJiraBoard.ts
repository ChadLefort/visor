import { savedBoard } from '@visor/shared/jira-boards';
import { DEFAULT_JIRA_BOARD, linkedProjectKeys } from '@visor/shared/jira-panel';

import { useSettings } from '@/web/settings/useSettings';

import { useBoardChoice } from './board-choice';

/**
 * The board this device follows: its own last pick when settings still have it, else the default
 * board. The built-in board stands in only where nothing read settings, like a story.
 */
export const useJiraBoard = () => {
  const settings = useSettings(false).data?.settings;
  const current = useBoardChoice();

  if (!settings) return DEFAULT_JIRA_BOARD;

  return savedBoard(settings, current) ?? settings.jiraBoard;
};

/**
 * The default board, which intake, Needs you and auto-archive follow on every device, so what one
 * device dismisses or archives is the same everywhere.
 */
export const useDefaultJiraBoard = () =>
  useSettings(false).data?.settings.jiraBoard ?? DEFAULT_JIRA_BOARD;

/** The project keys whose tickets branches and pull requests link: every saved board's. */
export const useLinkedProjectKeys = () => {
  const settings = useSettings(false).data?.settings;

  return linkedProjectKeys(
    settings ? [settings.jiraBoard, ...(settings.jiraBoards ?? [])] : [DEFAULT_JIRA_BOARD],
  );
};
