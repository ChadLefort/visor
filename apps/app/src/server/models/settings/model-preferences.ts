import type { Api, Model } from '@earendil-works/pi-ai';
import type { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { modelReference } from '@visor/shared/models/model-options';
import type { ModelOption } from '@visor/shared/models/model-options';
import {
  isOffered,
  ModelFavoriteSchema,
  ProviderModelsChoiceSchema,
} from '@visor/shared/models/model-preferences';
import type { ChosenModels, ModelPickerPreferences } from '@visor/shared/models/model-preferences';
import { parseRequest } from '@visor/shared/responses';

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

export const chosenByPi = async (
  patterns: readonly string[] | undefined,
  models: readonly Model<Api>[],
): Promise<ChosenModels | undefined> => {
  if (!patterns?.length) return undefined;

  // Pi resolves the patterns against `getAvailable`, the only part of its runtime it reads.
  const listed: Pick<ModelRuntime, 'getAvailable'> = { getAvailable: async () => models };
  const { resolveModelScopeWithDiagnostics } = await import('@earendil-works/pi-coding-agent');

  const { scopedModels } = await resolveModelScopeWithDiagnostics(
    [...patterns],
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- ModelRuntime is a class with private fields, and Pi's resolveModelScopeFromModels, which takes the models alone, isn't exported.
    listed as ModelRuntime,
  );

  // Pi offers every model when its patterns match none, so that's no choice here either.
  if (!scopedModels.length) return undefined;

  const chosen: ChosenModels = Object.fromEntries(
    models.map(({ provider }): [string, string[]] => [provider, []]),
  );

  for (const { model } of scopedModels) {
    if (!chosen[model.provider]?.includes(model.id)) chosen[model.provider]?.push(model.id);
  }

  return chosen;
};

const byProviderAndName = (left: ModelOption, right: ModelOption) =>
  left.provider.localeCompare(right.provider) ||
  (left.name.trim() || left.id).localeCompare(right.name.trim() || right.id);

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
