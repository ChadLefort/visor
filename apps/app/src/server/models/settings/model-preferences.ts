import type { Api, Model } from '@earendil-works/pi-ai';
import {
  type ModelRuntime,
  resolveModelScopeWithDiagnostics,
} from '@earendil-works/pi-coding-agent';
import {
  type ChosenModels,
  isOffered,
  ModelFavoriteSchema,
  type ModelPickerPreferences,
  ProviderModelsChoiceSchema,
} from '@visor/shared/models/model-preferences';
import { parseRequest } from '@visor/shared/responses';
import type { ModelOption } from '@visor/shared/types';

export const modelReference = (provider: string, modelId: string) => `${provider}/${modelId}`;

export const parseFavoriteInput = (input: unknown) =>
  parseRequest(
    ModelFavoriteSchema,
    input,
    'Provide a registered provider, modelId, and explicit favorite boolean.',
  );

export const parseProviderModelsInput = (input: unknown) =>
  parseRequest(
    ProviderModelsChoiceSchema,
    input,
    'Provide a provider and its chosen model ids, or null for all of its models.',
  );

/**
 * Pi's own `enabledModels` setting as a choice over `models`: every provider among them offers only
 * what the patterns name, resolved by Pi as its `/model` picker does. Without patterns, or when they
 * match nothing, no choice.
 */
export const chosenByPi = async (
  patterns: readonly string[] | undefined,
  models: readonly Model<Api>[],
): Promise<ChosenModels | undefined> => {
  if (!patterns?.length) return undefined;

  // Pi resolves the patterns against `getAvailable`, the only part of its runtime it reads.
  const listed: Pick<ModelRuntime, 'getAvailable'> = { getAvailable: async () => models };

  const { scopedModels } = await resolveModelScopeWithDiagnostics(
    [...patterns],
    listed as ModelRuntime,
  );

  // Pi offers every model when its patterns match none, so that's no choice here either.
  if (!scopedModels.length) return undefined;

  const chosen: ChosenModels = Object.create(null);

  for (const { provider } of models) chosen[provider] ??= [];

  for (const { model } of scopedModels)
    if (!chosen[model.provider]?.includes(model.id)) chosen[model.provider]?.push(model.id);

  return chosen;
};

const byProviderAndName = (left: ModelOption, right: ModelOption) =>
  left.provider.localeCompare(right.provider) ||
  (left.name.trim() || left.id).localeCompare(right.name.trim() || right.id);

/**
 * The models a picker offers, favorites first and then by provider, and the ones the owner left
 * out, so the model a chat still uses can show.
 */
export const pickerCatalog = (
  all: ModelOption[],
  favorites: readonly string[],
  chosen: ChosenModels,
): { models: ModelOption[]; hidden: ModelOption[]; preferences: ModelPickerPreferences } => {
  const starred = new Set(favorites);
  const reference = (model: ModelOption) => modelReference(model.provider, model.id);

  const models = all
    .filter((model) => isOffered(chosen, model))
    .sort(
      (left, right) =>
        Number(starred.has(reference(right))) - Number(starred.has(reference(left))) ||
        byProviderAndName(left, right),
    );

  const hidden = all.filter((model) => !isOffered(chosen, model)).sort(byProviderAndName);

  return {
    models,
    hidden,
    // A hidden favorite too, so the model in use shows its star.
    preferences: {
      favorites: [
        ...new Set([...models, ...hidden].map(reference).filter((key) => starred.has(key))),
      ],
    },
  };
};
