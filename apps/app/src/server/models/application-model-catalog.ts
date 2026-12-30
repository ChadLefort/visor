import type { Context } from '@earendil-works/chord/context';
import type { Conversation, Harness } from '@earendil-works/pi-durable';
import type { ModelCatalog, ModelVisibility } from '@visor/shared/chats/conversation';
import { modelReference } from '@visor/shared/models/model-options';
import type { ModelOption } from '@visor/shared/models/model-options';
import type {
  ChosenModels,
  ModelFavorite,
  ModelFavorites,
  ProviderModelsChoice,
} from '@visor/shared/models/model-preferences';
import { RequestError } from '@visor/shared/responses';

import { readTicketState } from '~/server/conversations/tickets';
import { modelOption } from '~/server/models/agent';
import type { ChosenModelRepository } from '~/server/models/settings/chosen-models';
import type { FavoriteRepository } from '~/server/models/settings/favorites';
import { chosenByPi, pickerCatalog } from '~/server/models/settings/model-preferences';

import type { ApplicationModelState } from './application-models';

type ModelCatalogOptions = {
  state: ApplicationModelState;
  favoriteRepository: FavoriteRepository;
  chosenModels: ChosenModelRepository;
  harness: Harness;
  context: Context;
  findConversation: (key: string) => Promise<Conversation>;
  serialize: <T>(key: string, work: () => Promise<T>) => Promise<T>;
};

type Choice = Pick<ModelVisibility, 'chosen' | 'source'>;

type Catalog = ModelCatalogOptions & {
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

    const known = state.models.getModels();

    if (
      !kept ||
      kept.patterns !== state.enabledModels ||
      kept.models !== state.models ||
      kept.count !== known.length
    ) {
      kept = {
        patterns: state.enabledModels,
        models: state.models,
        count: known.length,
        choice: chosenByPi(state.enabledModels, known),
      };
    }

    return kept.choice;
  };
};

const choiceOf = async ({ chosenModels, startingChoice }: Catalog): Promise<Choice> => {
  const saved = await chosenModels.read();

  if (saved) return { chosen: saved, source: 'visor' };

  const byPi = await startingChoice();

  return byPi ? { chosen: byPi, source: 'pi' } : { chosen: {}, source: 'none' };
};

const listedIn = (models: readonly { provider: string; id: string }[], input: ModelFavorite) =>
  models.some((model) => model.provider === input.provider && model.id === input.modelId);

const knownModels = async (state: ApplicationModelState) => {
  await state.whenLoaded();

  return state.models.getModels();
};

const pickedHere = async (options: Catalog, models: ModelOption[]) =>
  pickerCatalog(models, await options.favoriteRepository.read(), (await choiceOf(options)).chosen);

const modelsForSettings = async (options: Catalog): Promise<ModelCatalog> => {
  const models = (await knownModels(options.state)).map(modelOption);
  const { hidden: _hidden, ...catalog } = await pickedHere(options, models);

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

const setModelFavorite = (options: Catalog, input: ModelFavorite): Promise<ModelFavorites> =>
  options.serialize('model-favorites', async () => {
    const { favoriteRepository, state } = options;
    const known = listedIn(await knownModels(state), input);

    if (input.favorite && !known) {
      throw new RequestError('invalid-request', 'Only known models can be favorited.');
    }

    const reference = modelReference(input.provider, input.modelId);

    if (!known && !(await favoriteRepository.read()).includes(reference)) {
      throw new RequestError(
        'invalid-request',
        'Select a known model or an existing favorite reference.',
      );
    }

    return { favorites: await favoriteRepository.set(reference, input.favorite) };
  });

const availableCatalog = async (
  options: Catalog,
): Promise<Pick<ModelCatalog, 'models' | 'preferences' | 'runnable'>> => {
  const { state } = options;

  await state.whenLoaded();

  if (!state.initialized) return { models: [] };

  const runnable = await state.availableModels();

  const listed = runnable.map((model) => ({
    ...modelOption(model),
    ...(state.fromPackage(model.provider) ? { notInVm: true } : {}),
  }));

  return {
    ...(await pickedHere(options, listed)),
    runnable: runnable.map((model) => modelReference(model.provider, model.id)),
  };
};

const modelVisibility = async (options: Catalog): Promise<ModelVisibility> => {
  const { state } = options;

  await state.whenLoaded();

  const listed = state.initialized ? await state.availableModels() : [];

  return {
    models: pickerCatalog(listed.map(modelOption), [], {}).models,
    ...(await choiceOf(options)),
  };
};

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

export const createApplicationModelCatalog = (catalogOptions: ModelCatalogOptions) => {
  const options = { ...catalogOptions, startingChoice: startingChoice(catalogOptions.state) };

  return {
    modelsForTicket: (key: string) => modelsForTicket(options, key),
    modelsForSettings: () => modelsForSettings(options),
    availableModels: async (): Promise<ModelCatalog> => ({
      ...(await availableCatalog(options)),
      availability: 'available',
      workspace: { path: null, branch: null, reason: 'A new chat has no worktree yet.' },
    }),
    modelsInVm: async ({
      models,
      hidden = [],
      ...catalog
    }: ModelCatalog): Promise<ModelCatalog> => ({
      ...catalog,
      ...(await pickedHere(options, [...models, ...hidden])),
    }),
    setModelFavorite: (input: ModelFavorite) => setModelFavorite(options, input),
    modelVisibility: () => modelVisibility(options),
    setProviderModels: (input: ProviderModelsChoice) => setProviderModels(options, input),
  };
};
