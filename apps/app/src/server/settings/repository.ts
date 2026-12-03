import { RequestError } from '@visor/shared/responses';
import { restartSettings, SettingsUpdateSchema } from '@visor/shared/settings/settings';
import type {
  SettingsSnapshot,
  SettingsUpdate,
  SettingsValues,
} from '@visor/shared/settings/settings';
import type { SettingsFile } from '@visor/shared/settings/settings-file';
import * as z from 'zod/mini';

import type { OwnedStore } from '~/server/database/owned-store';
import { settings } from '~/server/database/schema';
import { createChosenModelRepository } from '~/server/models/settings/chosen-models';
import type { ChosenModelRepository } from '~/server/models/settings/chosen-models';
import { createFavoriteRepository } from '~/server/models/settings/favorites';
import type { FavoriteRepository } from '~/server/models/settings/favorites';

import { createSettingsFiles, openSettingsFiles } from './file-settings';
import type { SettingsFiles } from './file-settings';
import { defaultSettings, parseSettings } from './settings';

export type SavedSnapshot = Omit<SettingsSnapshot, 'sharing'>;

export type SettingsRepository = {
  read: () => Promise<SavedSnapshot>;
  update: (input: SettingsUpdate) => Promise<SavedSnapshot>;
  favorites: FavoriteRepository;
  chosenModels: ChosenModelRepository;
  watch: SettingsFiles['watch'];
  appearance: SettingsFiles['appearance'];
  file: () => Promise<SettingsFile>;
  close: () => void;
};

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

  if (!update.success) {
    throw new RequestError('invalid-request', 'Provide settings and their current revision.');
  }

  return { revision: update.data.revision, settings: parseSettings(update.data.settings) };
};

export const createSettingsRepository = async (
  store: Pick<OwnedStore, 'db' | 'access' | 'path'>,
): Promise<SettingsRepository> => {
  const files = await openSettingsFiles(store);
  const active = await files.read();
  const snapshot = () => settingsSnapshot(files.read, active);

  return {
    read: snapshot,
    update: async (input) => {
      await files.write(input.revision, parseSettings(input.settings));

      return snapshot();
    },
    favorites: createFavoriteRepository(store),
    chosenModels: createChosenModelRepository(store),
    watch: files.watch,
    appearance: files.appearance,
    file: files.status,
    close: files.close,
  };
};

export const initializeSettings = async (
  store: Pick<OwnedStore, 'db' | 'path'>,
  initial?: SettingsValues,
) => {
  await createSettingsFiles(store.path, initial ? parseSettings(initial) : defaultSettings());

  store.db
    .insert(settings)
    .values({ singleton: 1, revision: 1, value: 'null' })
    .onConflictDoNothing()
    .run();
};

export type ReadSettings = () => Promise<SettingsValues>;
