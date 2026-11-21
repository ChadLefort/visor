import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { ModelCatalog, ModelVisibility } from '@visor/shared/conversation';
import type {
  ChosenModels,
  ModelFavorite,
  ModelFavorites,
  ProviderModelsChoice,
} from '@visor/shared/models/model-preferences';
import { WorkflowControlError } from '@visor/shared/responses';
import { modelReference } from '@visor/shared/types';

import { readTicketState } from '@/server/conversations/tickets';
import { listedProvider, modelOption } from '@/server/models/agent';
import type { ApplicationModelsOptions } from '@/server/models/model-runtime';
import type { ChosenModelRepository } from '@/server/models/settings/chosen-models';
import type { FavoriteRepository } from '@/server/models/settings/favorites';
import { chosenByPi, pickerCatalog } from '@/server/models/settings/model-preferences';
import { readSettingsModelCatalog } from '@/server/models/settings/settings-catalog';

import type { ApplicationModelState } from './application-models';

type ModelCatalogOptions = {
  state: ApplicationModelState;
  modelOptions?: ApplicationModelsOptions;
  favoriteRepository: FavoriteRepository;
  chosenModels: ChosenModelRepository;
  harness: Harness;
  context: Context;
  findConversation: (key: string) => Promise<Conversation>;
  serialize: <T>(key: string, work: () => Promise<T>) => Promise<T>;
};

type SettingsMetadataCache = { settings?: ReturnType<typeof readSettingsModelCatalog> };

type Choice = Pick<ModelVisibility, 'chosen' | 'source'>;

type Catalog = ModelCatalogOptions & {
  /** Pi's `enabledModels` as a choice, the pickers' start until the owner saves one of their own. */
  startingChoice: () => Promise<ChosenModels | undefined>;
};

/**
 * Pi's `enabledModels` over every model Pi knows, not only those signed in, so a provider signed in
 * later starts narrowed too. Pi's resolver takes a few milliseconds over thousands of models, so the
 * answer is kept until Pi's settings or models load again or the catalog grows.
 */
const startingChoice = (state: ApplicationModelState) => {
  let kept:
    | {
        patterns: unknown;
        models: unknown;
        count: number;
        choice: Promise<ChosenModels | undefined>;
      }
    | undefined;

  return async () => {
    await state.whenLoaded();

    if (!state.initialized) return undefined;

    const known = state.models.getModels().filter(listedProvider);

    if (
      !kept ||
      kept.patterns !== state.enabledModels ||
      kept.models !== state.models ||
      kept.count !== known.length
    )
      kept = {
        patterns: state.enabledModels,
        models: state.models,
        count: known.length,
        choice: chosenByPi(state.enabledModels, known),
      };

    return kept.choice;
  };
};

// The owner's choice, else Pi's own `enabledModels`, else every model.
const choiceOf = async ({ chosenModels, startingChoice }: Catalog): Promise<Choice> => {
  const saved = await chosenModels.read();

  if (saved) return { chosen: saved, source: 'visor' };

  const byPi = await startingChoice();

  return byPi ? { chosen: byPi, source: 'pi' } : { chosen: {}, source: 'none' };
};

type FavoriteWording = { notListed: string; unknown: string };

// Turns one model's favorite on or off: one in the catalog, or one that's already a favorite.
const saveFavorite = async (
  repository: FavoriteRepository,
  input: ModelFavorite,
  known: boolean,
  wording: FavoriteWording,
): Promise<ModelFavorites> => {
  if (input.favorite && !known)
    throw new WorkflowControlError('invalid-request', wording.notListed);

  const reference = modelReference(input.provider, input.modelId);

  if (!input.favorite && !known && !(await repository.read()).includes(reference))
    throw new WorkflowControlError('invalid-request', wording.unknown);

  return { favorites: await repository.set(reference, input.favorite) };
};

const listedIn = (models: readonly { provider: string; id: string }[], input: ModelFavorite) =>
  models.some((model) => model.provider === input.provider && model.id === input.modelId);

// Every model Pi knows, whether or not it can run here, and the ones the pickers leave out. Before
// Pi's runtime loads, only Visor's own choice can say which.
const settingsModelMetadata = async (
  options: Catalog,
  cache: SettingsMetadataCache,
): Promise<{ models: ModelCatalog['models']; chosen: ChosenModels }> => {
  const { state, modelOptions } = options;

  await state.whenLoaded();

  if (state.initialized) {
    const models = state.models.getModels().filter(listedProvider);

    return { models: models.map(modelOption), ...(await choiceOf(options)) };
  }

  cache.settings ??= (modelOptions?.readSettingsCatalog ?? readSettingsModelCatalog)().catch(
    (error: unknown) => {
      cache.settings = undefined;
      throw error;
    },
  );

  const { models } = await cache.settings;

  return { models, chosen: (await options.chosenModels.read()) ?? {} };
};

const modelsForSettings = async (
  options: Catalog,
  cache: SettingsMetadataCache,
): Promise<ModelCatalog> => {
  const { models, chosen } = await settingsModelMetadata(options, cache);

  // Every model Pi knows is too many to send the hidden ones too.
  const { hidden: _hidden, ...catalog } = pickerCatalog(
    models,
    await options.favoriteRepository.read(),
    chosen,
  );

  return {
    ...catalog,
    availability: 'known',
    workspace: {
      path: null,
      branch: null,
      reason: 'Metadata only; provider availability is not checked.',
    },
  };
};

// The answer is the favorites themselves, which the page writes into the lists it shows.
const setSettingsModelFavorite = async (
  options: Catalog,
  cache: SettingsMetadataCache,
  input: ModelFavorite,
): Promise<ModelFavorites> =>
  options.serialize('model-favorites', async () => {
    const { models } = await settingsModelMetadata(options, cache);

    return saveFavorite(options.favoriteRepository, input, listedIn(models, input), {
      notListed: 'Only known models can be favorited.',
      unknown: 'Select a known model or an existing favorite reference.',
    });
  });

// Only models with a working login here, unlike the Settings catalog, so a choice can start.
const availableCatalog = async (
  options: Catalog,
): Promise<Pick<ModelCatalog, 'models' | 'preferences' | 'runnable'>> => {
  const { state } = options;

  await state.whenLoaded();

  if (!state.initialized) return { models: [] };

  const runnable = await state.availableModels();
  const listed = runnable.filter(listedProvider);
  const { chosen } = await choiceOf(options);

  return {
    ...pickerCatalog(listed.map(modelOption), await options.favoriteRepository.read(), chosen),
    runnable: runnable.map((model) => modelReference(model.provider, model.id)),
  };
};

/** Every model with a working login here and which of them the pickers offer, for Settings. */
const modelVisibility = async (options: Catalog): Promise<ModelVisibility> => {
  const { state } = options;

  await state.whenLoaded();

  const listed = state.initialized ? (await state.availableModels()).filter(listedProvider) : [];

  return {
    models: pickerCatalog(listed.map(modelOption), [], {}).models,
    ...(await choiceOf(options)),
  };
};

// One provider's choice laid over the rest. The first one made keeps what the pickers offered
// before it, Pi's `enabledModels` included, for every other provider, signed in yet or not.
const setProviderModels = (options: Catalog, input: ProviderModelsChoice) =>
  options.serialize('model-visibility', async () => {
    const { chosen } = await choiceOf(options);
    const next = { ...chosen };

    if (input.chosen) next[input.provider] = input.chosen;
    else delete next[input.provider];

    await options.chosenModels.write(next);

    return modelVisibility(options);
  });

const modelsForTicket = async (options: Catalog, key: string): Promise<ModelCatalog> => {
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
  options: Catalog,
  key: string,
  input: ModelFavorite,
): Promise<ModelFavorites> => {
  const { state, findConversation } = options;

  return options.serialize('model-favorites', async () => {
    await findConversation(key);
    await state.initialize();

    const available = (await state.availableModels()).filter(listedProvider);

    return saveFavorite(options.favoriteRepository, input, listedIn(available, input), {
      notListed: 'Only available models can be favorited.',
      unknown: 'Select an available model or an existing favorite reference.',
    });
  });
};

export const createApplicationModelCatalog = (catalogOptions: ModelCatalogOptions) => {
  const cache: SettingsMetadataCache = {};
  const options = { ...catalogOptions, startingChoice: startingChoice(catalogOptions.state) };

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
    modelVisibility: () => modelVisibility(options),
    setProviderModels: (input: ProviderModelsChoice) => setProviderModels(options, input),
  };
};
