import { type Appearance, DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import {
  type ChosenModels,
  ChosenModelsSchema,
  ModelReferenceSchema,
} from '@visor/shared/models/model-preferences';
import { RequestError } from '@visor/shared/responses';
import { restartSettings, type SettingsValues } from '@visor/shared/settings';
import * as z from 'zod/mini';

import type { ChosenModelRepository } from '~/server/models/settings/chosen-models';
import {
  FAVORITE_LIMIT,
  type FavoriteRepository,
  favoritesFull,
} from '~/server/models/settings/favorites';

import type { SettingsRepository } from './repository';
import { parseSettings } from './settings';

const createMemoryFavorites = (): FavoriteRepository => {
  const values = new Set<string>();

  return {
    read: async () => [...values],
    set: async (reference, favorite) => {
      z.parse(ModelReferenceSchema, reference);

      if (!favorite) values.delete(reference);
      else if (values.size >= FAVORITE_LIMIT && !values.has(reference)) throw favoritesFull();
      else values.add(reference);

      return [...values];
    },
  };
};

const createMemoryChosenModels = (): ChosenModelRepository => {
  let saved: ChosenModels | undefined;

  return {
    read: async () => saved && structuredClone(saved),
    write: async (chosen) => {
      saved = structuredClone(z.parse(ChosenModelsSchema, chosen));
    },
  };
};

const createMemoryAppearance = (): SettingsRepository['appearance'] => {
  const listeners = new Set<() => void>();
  let saved: Appearance = DEFAULT_APPEARANCE;

  return {
    read: async () => structuredClone(saved),
    update: async (change) => {
      saved = structuredClone(change(saved));

      for (const listener of listeners) listener();

      return structuredClone(saved);
    },
    watch: (changed) => {
      listeners.add(changed);

      return () => listeners.delete(changed);
    },
    adopt: async () => true,
  };
};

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
  const listeners = new Set<(values: SettingsValues) => void>();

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

      for (const listener of listeners) listener(saved.settings);

      return read();
    },
    favorites: createMemoryFavorites(),
    chosenModels: createMemoryChosenModels(),
    retiredProjectsFolder: async () => retired,
    watch: (changed) => {
      listeners.add(changed);

      return () => listeners.delete(changed);
    },
    appearance: createMemoryAppearance(),
    file: async () => ({ path: '/fixture/config.json' }),
    close: () => {},
  };
};
