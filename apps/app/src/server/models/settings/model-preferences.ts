import { join, resolve } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import { isRecord } from '@visor/shared/json-shape';
import {
  isIdentifier,
  ModelFavoriteSchema,
  type ModelPickerPreferences,
  ModelReferenceSchema,
} from '@visor/shared/models/model-preferences';
import { providerUsageFamily } from '@visor/shared/models/provider-usage';
import { parseRequest } from '@visor/shared/responses';
import type { ModelOption } from '@visor/shared/types';
import * as z from 'zod';

import { homeDirectory } from '@/server/runtime/home';

import { readSettingsJson } from './global-settings-file';

export type PickerPreferences = {
  profile: ModelPickerPreferences['profile'];
  includeModels: Record<string, string[]>;
  favorites: string[];
  filter: ModelPickerPreferences['filter'];
};

export type FavoriteOverride = { key: string; favorite: boolean };

export const modelReference = (provider: string, modelId: string) => `${provider}/${modelId}`;

const unavailable = (): never => {
  throw new Error(
    'Pi model picker preferences are unavailable. Check the global model-switcher settings.',
  );
};

export const pickerPreferencesFromSettings = (modelSwitcher: unknown): PickerPreferences => {
  const base: PickerPreferences = {
    profile: 'personal',
    includeModels: {},
    favorites: [],
    filter: 'unrestricted',
  };

  if (modelSwitcher === undefined) return base;

  if (!isRecord(modelSwitcher)) return unavailable();

  if (modelSwitcher.includeModels === undefined) return base;

  const included = modelSwitcher.includeModels;

  if (!isRecord(included) || Object.keys(included).length > 100) return unavailable();

  const includeModels: Record<string, string[]> = Object.create(null);
  let count = 0;

  for (const [provider, models] of Object.entries(included)) {
    if (
      !isIdentifier(provider, 100) ||
      provider.includes('/') ||
      !Array.isArray(models) ||
      models.length > 256 ||
      !models.every((model): model is string => isIdentifier(model, 200))
    )
      return unavailable();

    count += models.length;

    if (count > 4096) return unavailable();

    includeModels[provider] = [...new Set(models)];
  }

  return { ...base, includeModels, filter: 'pi-model-switcher' };
};

const readJson = (path: string, maxBytes?: number): unknown => {
  try {
    return readSettingsJson(path, maxBytes);
  } catch {
    return unavailable();
  }
};

export const readPiPickerPreferences = (
  options: {
    agentDir?: string;
    home?: string;
    env?: Partial<Pick<NodeJS.ProcessEnv, 'VISOR_PROFILE' | 'VISOR_PROFILE_SETTINGS_PATH'>>;
    /** `modelSwitcher` from Pi's settings when they were already read, so they aren't read again. */
    modelSwitcher?: unknown;
  } = {},
): PickerPreferences => {
  const agentDir = options.agentDir ?? getAgentDir();
  const env = options.env ?? process.env;
  const settings = 'modelSwitcher' in options ? options : readJson(join(agentDir, 'settings.json'));

  if (settings !== undefined && !isRecord(settings)) return unavailable();

  const preferences = pickerPreferencesFromSettings(
    isRecord(settings) ? settings.modelSwitcher : undefined,
  );

  let profile: ModelPickerPreferences['profile'] = 'personal';
  const fromEnv = env.VISOR_PROFILE?.trim();

  if (fromEnv === 'personal' || fromEnv === 'work') profile = fromEnv;
  else {
    let settings: unknown;

    try {
      settings = readJson(
        env.VISOR_PROFILE_SETTINGS_PATH?.trim()
          ? resolve(env.VISOR_PROFILE_SETTINGS_PATH.trim())
          : join(options.home ?? homeDirectory(), '.pi/agent/profile-settings.json'),
        16384,
      );
    } catch {
      // Unreadable optional profile settings leave the default picker preferences.

      settings = undefined;
    }

    if (
      isRecord(settings) &&
      (settings.activeProfile === 'personal' || settings.activeProfile === 'work')
    )
      profile = settings.activeProfile;
  }

  let favorites: unknown;

  try {
    favorites = readJson(join(agentDir, 'extensions/model-switcher', `favorites.${profile}.json`));
  } catch {
    // Missing or unreadable favorites leave the picker with no saved favorites.

    favorites = undefined;
  }

  return {
    ...preferences,
    profile,
    favorites:
      Array.isArray(favorites) && favorites.length <= 2048
        ? [...new Set(favorites.filter((value) => z.validate(ModelReferenceSchema, value)))]
        : [],
  };
};

export const parseFavoriteInput = (input: unknown) =>
  parseRequest(
    ModelFavoriteSchema,
    input,
    'Provide a registered provider, modelId, and explicit favorite boolean.',
  );

export const readFavoriteOverrides = (input: unknown): FavoriteOverride[] => {
  if (!Array.isArray(input) || input.length > 2048) return unavailable();

  const overrides = input.map((value) => {
    if (
      !isRecord(value) ||
      !z.validate(ModelReferenceSchema, value.key) ||
      typeof value.favorite !== 'boolean'
    )
      return unavailable();

    return { key: value.key, favorite: value.favorite };
  });

  if (new Set(overrides.map((item) => item.key)).size !== overrides.length) return unavailable();

  return overrides;
};

// Providers visor reads usage limits for, the ones the owner actually uses, plus any the owner
// chose in Pi's scoped models or starred. Without any of visor's, every model shows.
const usedProviders = (
  available: ModelOption[],
  preferences: PickerPreferences,
  favorites: ReadonlySet<string>,
) => {
  const tracked = (model: ModelOption) => providerUsageFamily(model.provider) !== null;

  if (!available.some(tracked)) return available;

  return available.filter(
    (model) =>
      tracked(model) ||
      Object.hasOwn(preferences.includeModels, model.provider) ||
      favorites.has(modelReference(model.provider, model.id)),
  );
};

/** Pi's favorites with Visor's own stars and unstars laid over them. */
export const favoritesWith = (favorites: readonly string[], overrides: FavoriteOverride[]) => {
  const all = new Set(favorites);

  for (const override of overrides) {
    if (override.favorite) all.add(override.key);
    else all.delete(override.key);
  }

  return all;
};

export const pickerCatalog = (
  all: ModelOption[],
  preferences: PickerPreferences,
  overrides: FavoriteOverride[],
): { models: ModelOption[]; preferences: ModelPickerPreferences } => {
  const favorites = favoritesWith(preferences.favorites, overrides);

  const available = usedProviders(all, preferences, favorites);

  const filtered = available.filter((model) => {
    const included = Object.hasOwn(preferences.includeModels, model.provider)
      ? preferences.includeModels[model.provider]
      : undefined;

    return included === undefined || included.includes(model.id);
  });

  const models = [...filtered].sort((left, right) => {
    const favorite =
      Number(favorites.has(modelReference(right.provider, right.id))) -
      Number(favorites.has(modelReference(left.provider, left.id)));

    return (
      favorite ||
      left.provider.localeCompare(right.provider) ||
      (left.name.trim() || left.id).localeCompare(right.name.trim() || right.id)
    );
  });

  return {
    models,
    preferences: {
      profile: preferences.profile,
      filter: preferences.filter,
      favorites: [
        ...new Set(
          models
            .map((model) => modelReference(model.provider, model.id))
            .filter((key) => favorites.has(key)),
        ),
      ],
    },
  };
};
