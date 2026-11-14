import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { ModelCatalog } from '@visor/shared/conversation';
import type { ModelFavorite, ModelFavorites } from '@visor/shared/models/model-preferences';
import { WorkflowControlError } from '@visor/shared/responses';

import { readTicketState } from '@/server/conversations/tickets';
import { listedProvider, modelOption } from '@/server/models/agent';
import type { ApplicationModelsOptions } from '@/server/models/model-runtime';
import type { FavoriteRepository } from '@/server/models/settings/favorites';
import {
  type FavoriteOverride,
  favoritesWith,
  modelReference,
  pickerCatalog,
  readFavoriteOverrides,
} from '@/server/models/settings/model-preferences';
import { readSettingsModelCatalog } from '@/server/models/settings/settings-catalog';

import type { ApplicationModelState } from './application-models';

type ModelCatalogOptions = {
  state: ApplicationModelState;
  modelOptions?: ApplicationModelsOptions;
  favoriteRepository: FavoriteRepository;
  harness: Harness;
  context: Context;
  findConversation: (key: string) => Promise<Conversation>;
  serialize: <T>(key: string, work: () => Promise<T>) => Promise<T>;
};

type SettingsMetadataCache = { settings?: ReturnType<typeof readSettingsModelCatalog> };

const setOverride = (
  overrides: FavoriteOverride[],
  existing: FavoriteOverride | undefined,
  reference: string,
  favorite: boolean,
) => {
  if (existing) {
    existing.favorite = favorite;

    return;
  }

  if (overrides.length >= 2048)
    throw new WorkflowControlError(
      'invalid-request',
      'The local favorite override limit has been reached.',
    );

  overrides.push({ key: reference, favorite });
};

// Pi's picker preferences, which favorites are kept against.
const requirePreferences = (state: ApplicationModelState) => {
  if (state.preferencesError || !state.preferences)
    throw new Error(state.preferencesError ?? 'Pi model picker preferences are unavailable.');

  return state.preferences;
};

type FavoriteWording = { notListed: string; unknown: string };

// Turns one model's favorite on or off: one the picker lists, or one that's already a favorite.
const saveFavorite = async (
  repository: FavoriteRepository,
  preferences: { profile: Parameters<FavoriteRepository['read']>[0]; favorites: readonly string[] },
  input: ModelFavorite,
  listed: boolean,
  wording: FavoriteWording,
) => {
  if (input.favorite && !listed)
    throw new WorkflowControlError('invalid-request', wording.notListed);

  const reference = modelReference(input.provider, input.modelId);
  const overrides = readFavoriteOverrides(await repository.read(preferences.profile));
  const existing = overrides.find((item) => item.key === reference);

  if (!input.favorite && !listed && !existing && !preferences.favorites.includes(reference))
    throw new WorkflowControlError('invalid-request', wording.unknown);

  setOverride(overrides, existing, reference, input.favorite);
  await repository.write(preferences.profile, overrides);

  return { favorites: [...favoritesWith(preferences.favorites, overrides)] };
};

const listedIn = (models: readonly { provider: string; id: string }[], input: ModelFavorite) =>
  models.some((model) => model.provider === input.provider && model.id === input.modelId);

const settingsModelMetadata = async (
  { state, modelOptions }: ModelCatalogOptions,
  cache: SettingsMetadataCache,
) => {
  await state.whenLoaded();

  if (state.initialized) {
    const preferences = requirePreferences(state);

    return {
      models: state.models.getModels().filter(listedProvider).map(modelOption),
      preferences,
    };
  }

  cache.settings ??= (modelOptions?.readSettingsCatalog ?? readSettingsModelCatalog)().catch(
    (error: unknown) => {
      cache.settings = undefined;
      throw error;
    },
  );

  return cache.settings;
};

const modelsForSettings = async (
  options: ModelCatalogOptions,
  cache: SettingsMetadataCache,
): Promise<ModelCatalog> => {
  const metadata = await settingsModelMetadata(options, cache);

  return {
    ...pickerCatalog(
      metadata.models,
      metadata.preferences,
      await options.favoriteRepository.read(metadata.preferences.profile),
    ),
    availability: 'known',
    workspace: {
      path: null,
      branch: null,
      reason: 'Metadata only; provider availability is not checked.',
    },
  };
};

// The list is read once, to check the model is in it; the answer is the favorites themselves,
// which the page writes into the lists it shows.
const setSettingsModelFavorite = async (
  options: ModelCatalogOptions,
  cache: SettingsMetadataCache,
  input: ModelFavorite,
): Promise<ModelFavorites> =>
  options.serialize('model-favorites', async () => {
    const { models, preferences } = await settingsModelMetadata(options, cache);

    const listed = pickerCatalog(
      models,
      preferences,
      await options.favoriteRepository.read(preferences.profile),
    ).models;

    return saveFavorite(options.favoriteRepository, preferences, input, listedIn(listed, input), {
      notListed: 'Only known models included in the Pi model picker can be favorited.',
      unknown: 'Select a known model or an existing favorite reference.',
    });
  });

// Only models with a working login here, unlike the Settings catalog, so a choice can start.
const availableCatalog = async ({
  state,
  favoriteRepository,
}: ModelCatalogOptions): Promise<Pick<ModelCatalog, 'models' | 'preferences' | 'runnable'>> => {
  await state.whenLoaded();

  const runnable = state.initialized ? await state.availableModels() : [];

  let catalog: Pick<ModelCatalog, 'models' | 'preferences' | 'runnable'> = {
    models: runnable.filter(listedProvider).map(modelOption),
    ...(state.initialized
      ? { runnable: runnable.map((model) => `${model.provider}/${model.id}`) }
      : {}),
  };

  if (state.initialized) {
    const preferences = requirePreferences(state);

    catalog = {
      ...pickerCatalog(
        catalog.models,
        preferences,
        await favoriteRepository.read(preferences.profile),
      ),
      runnable: catalog.runnable,
    };
  }

  return catalog;
};

const modelsForTicket = async (
  options: ModelCatalogOptions,
  key: string,
): Promise<ModelCatalog> => {
  const conversation = await options.findConversation(key);

  const ticket = await options.harness.commit(
    (tx) => readTicketState(tx, conversation.id),
    options.context,
  );

  return {
    ...(await availableCatalog(options)),
    availability: 'available',
    workspace: ticket.workspace
      ? { path: ticket.workspace, branch: ticket.branch ?? null }
      : { path: null, branch: null, reason: 'The worktree is created when Reproduce begins.' },
  };
};

const setModelFavorite = async (
  options: ModelCatalogOptions,
  key: string,
  input: ModelFavorite,
): Promise<ModelFavorites> => {
  const { state, findConversation } = options;

  return options.serialize('model-favorites', async () => {
    await findConversation(key);
    await state.initialize();

    const preferences = requirePreferences(state);

    const available = pickerCatalog(
      (await state.availableModels()).filter(listedProvider).map(modelOption),
      preferences,
      [],
    ).models;

    return saveFavorite(
      options.favoriteRepository,
      preferences,
      input,
      listedIn(available, input),
      {
        notListed: 'Only available models included in the Pi model picker can be favorited.',
        unknown: 'Select an available model or an existing favorite reference.',
      },
    );
  });
};

export const createApplicationModelCatalog = (options: ModelCatalogOptions) => {
  const cache: SettingsMetadataCache = {};

  return {
    modelsForTicket: (key: string) => modelsForTicket(options, key),
    modelsForSettings: () => modelsForSettings(options, cache),
    availableModels: async (): Promise<ModelCatalog> => ({
      ...(await availableCatalog(options)),
      availability: 'available',
      workspace: { path: null, branch: null, reason: 'A new chat has no worktree yet.' },
    }),
    setSettingsModelFavorite: (input: ModelFavorite) =>
      setSettingsModelFavorite(options, cache, input),
    setModelFavorite: (key: string, input: ModelFavorite) => setModelFavorite(options, key, input),
  };
};
