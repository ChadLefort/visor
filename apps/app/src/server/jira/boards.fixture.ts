import { savedBoard } from '@visor/shared/jira/jira-boards';
import type {
  SettingsSnapshot,
  SettingsUpdate,
  SettingsValues,
} from '@visor/shared/settings/settings';

import { createJiraView } from './board-reads';
import { createJiraBoards } from './boards';
import type { JiraRest } from './panel';

export const memorySettings = (settings: SettingsValues) => {
  let saved: SettingsSnapshot = {
    revision: 1,
    activeRevision: 1,
    restartRequired: false,
    sharing: false,
    settings,
  };

  return {
    snapshot: async () => saved,
    update: async ({ revision, settings: next }: SettingsUpdate) => {
      if (revision !== saved.revision) throw new Error('Settings changed; reload before saving.');

      saved = { ...saved, revision: revision + 1, settings: next };

      return saved;
    },
  };
};

export const memoryJira = (rest: JiraRest, values: SettingsValues) => {
  const settings = memorySettings(values);

  const view = createJiraView(rest, async (id) => {
    const saved = (await settings.snapshot()).settings;

    return savedBoard(saved, id) ?? saved.jiraBoard;
  });

  return { settings, view, boards: createJiraBoards({ view: () => view, settings }) };
};
