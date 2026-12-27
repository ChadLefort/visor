import { savedBoard } from '@visor/shared/jira/jira-boards';
import { DEFAULT_JIRA_BOARD, linkedProjectKeys } from '@visor/shared/jira/jira-panel';

import { useSettings } from '~/web/settings/useSettings';

import { useBoardChoice } from './board-choice';

export const useJiraBoard = () => {
  const settings = useSettings(false).data?.settings;
  const current = useBoardChoice();

  if (!settings) return DEFAULT_JIRA_BOARD;

  return savedBoard(settings, current) ?? settings.jiraBoard;
};

export const useDefaultJiraBoard = () =>
  useSettings(false).data?.settings.jiraBoard ?? DEFAULT_JIRA_BOARD;

export const useLinkedProjectKeys = () => {
  const settings = useSettings(false).data?.settings;

  return linkedProjectKeys(
    settings ? [settings.jiraBoard, ...(settings.jiraBoards ?? [])] : [DEFAULT_JIRA_BOARD],
  );
};
