import { useApp } from '@visor/cli-shared/app/context';
import { useReadQuery } from '@visor/cli-shared/chat/backend/useRead';
import { useRun } from '@visor/cli-shared/hooks/useRun';
import { Picker } from '@visor/cli-shared/popup/Picker';
import { API_PATHS, apiPath } from '@visor/shared/api/api-paths';
import { JIRA_BOARD_TYPES, JiraBoardListSchema } from '@visor/shared/jira/jira-boards';
import { JIRA_SETUP_COPY } from '@visor/shared/jira/jira-setup';
import * as z from 'zod/mini';

import { useReadAgain } from '../flow/settings';

export const BoardPicker = ({ chosen }: { chosen?: number }) => {
  const { chats } = useApp();
  const run = useRun();
  const readAgain = useReadAgain();
  const { data, error } = useReadQuery({ path: API_PATHS.jiraBoards, schema: JiraBoardListSchema });

  const choose = (id: number) =>
    run(async () => {
      await chats.post(apiPath('defaultJiraBoard', { id: String(id) }), {}, z.unknown());
      await readAgain(API_PATHS.settings);
    });

  return (
    <Picker
      title="Jira board"
      note={JIRA_SETUP_COPY.board}
      initial={chosen === undefined ? undefined : String(chosen)}
      items={(data?.boards ?? []).map(({ id, name, type, project }) => ({
        id: String(id),
        label: name,
        detail: [project?.key, JIRA_BOARD_TYPES[type] ?? type].filter(Boolean).join('  '),
        also: project?.name,
        current: id === chosen,
        run: () => choose(id),
      }))}
      empty={error?.message ?? (data ? JIRA_SETUP_COPY.noBoards : 'Reading the boards...')}
    />
  );
};
