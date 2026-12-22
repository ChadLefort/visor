import { API_PATHS } from '@visor/shared/api/api-paths';
import { DEFAULT_JIRA_BOARD, JiraBoardSchema } from '@visor/shared/jira/jira-panel';
import * as z from 'zod/mini';

import { useRead } from '../backend/useRead';

const BoardSettingsSchema = z.object({
  settings: z.object({ jiraBoard: JiraBoardSchema }),
});

export const useJiraBoard = () =>
  useRead({ path: API_PATHS.settings, schema: BoardSettingsSchema })?.settings.jiraBoard ??
  DEFAULT_JIRA_BOARD;
