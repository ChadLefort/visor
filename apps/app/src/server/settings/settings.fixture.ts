import { RequestError } from '@visor/shared/responses';
import { restartSettings, type SettingsValues } from '@visor/shared/settings';

import { createMemoryChosenModels } from '@/server/models/settings/chosen-models';
import { createMemoryFavorites } from '@/server/models/settings/favorites';

import type { SettingsRepository } from './repository';
import { parseSettings } from './settings';

/**
 * Settings held in memory for tests that don't need the profile's settings file. A
 * `projectsFolder` stands for one a profile saved before projects, until settings are saved.
 */
export const createMemorySettings = ({
  database: _database,
  projectsFolder,
  ...initial
}: SettingsValues & { database?: string; projectsFolder?: string }): SettingsRepository => {
  const active = { revision: 1, settings: parseSettings(initial) };
  let saved = active;
  let retired = projectsFolder;

  const read = async () => ({
    ...structuredClone(saved),
    activeRevision: active.revision,
    restartRequired: !Bun.deepEquals(
      restartSettings(saved.settings),
      restartSettings(active.settings),
    ),
  });

  return {
    read,
    update: async ({ revision, settings }) => {
      if (revision !== saved.revision)
        throw new RequestError('settings-conflict', 'Settings changed. Reload before saving.');

      saved = { revision: revision + 1, settings: parseSettings(settings) };
      retired = undefined;

      return read();
    },
    favorites: createMemoryFavorites(),
    chosenModels: createMemoryChosenModels(),
    retiredProjectsFolder: async () => retired,
  };
};
