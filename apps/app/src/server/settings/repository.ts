import { RequestError } from '@visor/shared/responses';
import {
  restartSettings,
  type SettingsSnapshot,
  type SettingsUpdate,
  SettingsUpdateSchema,
  type SettingsValues,
} from '@visor/shared/settings';
import * as z from 'zod/mini';

import type { OwnedStore } from '@/server/database/owned-store';
import { settings } from '@/server/database/schema';
import {
  type ChosenModelRepository,
  createChosenModelRepository,
} from '@/server/models/settings/chosen-models';
import {
  createFavoriteRepository,
  type FavoriteRepository,
} from '@/server/models/settings/favorites';

import { createSettingsFile, openFileSettings } from './file-settings';
import { defaultSettings, parseSettings } from './settings';

/** The settings as the profile holds them, without what this backend adds about itself. */
export type SavedSnapshot = Omit<SettingsSnapshot, 'sharing'>;

export type SettingsRepository = {
  read: () => Promise<SavedSnapshot>;
  update: (input: SettingsUpdate) => Promise<SavedSnapshot>;
  favorites: FavoriteRepository;
  chosenModels: ChosenModelRepository;
  /** The Projects folder the file still holds from before projects, until settings are saved. */
  retiredProjectsFolder: () => Promise<string | undefined>;
};

type SettingsStore = Pick<OwnedStore, 'db' | 'access' | 'path'>;

type SavedSettings = { revision: number; settings: SettingsValues };

const settingsSnapshot = async (
  read: () => Promise<SavedSettings>,
  active: SavedSettings,
): Promise<SavedSnapshot> => {
  const { revision, settings: values } = await read();
  const saved = { revision, settings: values };
  const savedRuntime = restartSettings(saved.settings);
  const activeRuntime = restartSettings(active.settings);

  return {
    ...saved,
    activeRevision: active.revision,
    restartRequired: !Bun.deepEquals(savedRuntime, activeRuntime),
  };
};

export const parseSettingsUpdate = (input: unknown): SettingsUpdate => {
  const update = z.safeParse(z.extend(SettingsUpdateSchema, { settings: z.unknown() }), input);

  if (!update.success)
    throw new RequestError('invalid-request', 'Provide settings and their current revision.');

  return { revision: update.data.revision, settings: parseSettings(update.data.settings) };
};

export const createSettingsRepository = async (
  store: SettingsStore,
): Promise<SettingsRepository> => {
  const { access } = store;
  const file = await access.run(() => openFileSettings(store));
  const active = await access.run(file.read);
  const snapshot = () => settingsSnapshot(file.read, active);

  return {
    read: () => access.run(snapshot),
    update: (input) =>
      access.run(async () => {
        await file.write(input.revision, parseSettings(input.settings));

        return snapshot();
      }),
    favorites: createFavoriteRepository(store),
    chosenModels: createChosenModelRepository(store),
    retiredProjectsFolder: () => access.run(async () => (await file.read()).projectsFolder),
  };
};

/** Seeds a new profile: its settings file and the row that tracks the file's revision. */
export const initializeSettings = async (
  store: Pick<OwnedStore, 'db' | 'path'>,
  initial?: SettingsValues,
) => {
  const value = await createSettingsFile(
    store.path,
    initial ? parseSettings(initial) : defaultSettings(),
  );

  store.db
    .insert(settings)
    .values({ singleton: 1, revision: 1, value })
    .onConflictDoNothing()
    .run();
};

export type ReadSettings = () => Promise<SettingsValues>;
