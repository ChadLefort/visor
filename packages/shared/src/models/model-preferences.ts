import * as z from 'zod/mini';

export const MAX_PROVIDER_LENGTH = 100;
export const MAX_MODEL_ID_LENGTH = 200;

const reference = (value: string) => {
  if (/\p{Cc}/u.test(value)) return false;

  const slash = value.indexOf('/');
  const provider = value.slice(0, slash);
  const modelId = value.slice(slash + 1);

  return (
    slash > 0 &&
    provider.length <= MAX_PROVIDER_LENGTH &&
    provider.trim() === provider &&
    modelId.length > 0 &&
    modelId.length <= MAX_MODEL_ID_LENGTH &&
    modelId.trim() === modelId
  );
};

/** `provider/modelId`, as favorites and saved model picks name a model. */
export const ModelReferenceSchema = z.string().check(z.refine(reference));

/** Parses a `provider/modelId` reference using the same rules as `ModelReferenceSchema`. */
export const parseModelReferenceParts = (
  value: string | undefined,
): { provider: string; modelId: string } | undefined => {
  if (!value || !reference(value)) return undefined;

  const slash = value.indexOf('/');

  return { provider: value.slice(0, slash), modelId: value.slice(slash + 1) };
};

/** What a picker shows with its models: which of them the owner starred. */
export const ModelPickerPreferencesSchema = z.object({
  favorites: z.array(ModelReferenceSchema).check(
    z.maxLength(4096),
    z.refine((favorites) => new Set(favorites).size === favorites.length),
  ),
});

export type ModelPickerPreferences = z.infer<typeof ModelPickerPreferencesSchema>;

/** What starring a model answers with: every favorite now, some of which a given list may not show. */
export const ModelFavoritesSchema = z.object({
  favorites: z.array(ModelReferenceSchema).check(z.maxLength(8192)),
});

export type ModelFavorites = z.infer<typeof ModelFavoritesSchema>;

/** A provider or model name: up to `max` characters, trimmed, with no control characters. */
export const identifier = (max: number) =>
  z.string().check(
    z.minLength(1),
    z.maxLength(max),
    z.refine((value) => value.trim() === value && !/\p{Cc}/u.test(value)),
  );

export const isIdentifier = (value: unknown, max: number): value is string =>
  z.safeParse(identifier(max), value).success;

const ProviderIdSchema = identifier(100).check(z.refine((value) => !value.includes('/')));

const ModelIdsSchema = z.array(identifier(200)).check(
  z.maxLength(4096),
  z.refine((ids) => new Set(ids).size === ids.length),
);

/**
 * The providers whose models the owner narrowed, each with the models the pickers offer from it. A
 * provider not named offers all of its models, including ones it adds later.
 */
export const ChosenModelsSchema = z
  .record(ProviderIdSchema, ModelIdsSchema)
  .check(z.refine((chosen) => Object.keys(chosen).length <= 256));

export type ChosenModels = z.infer<typeof ChosenModelsSchema>;

/** Whether the pickers offer `model`: every model of a provider not narrowed, else the chosen. */
export const isOffered = (chosen: ChosenModels, model: { provider: string; id: string }) =>
  !Object.hasOwn(chosen, model.provider) || chosen[model.provider]?.includes(model.id) === true;

/** One provider's models in the pickers: all of them, or only the chosen ones. */
export const ProviderModelsChoiceSchema = z.strictObject({
  provider: ProviderIdSchema,
  chosen: z.nullable(ModelIdsSchema),
});

export type ProviderModelsChoice = z.infer<typeof ProviderModelsChoiceSchema>;

/** Starring or unstarring a model in the picker. */
export const ModelFavoriteSchema = z.strictObject({
  provider: ProviderIdSchema,
  modelId: identifier(200),
  favorite: z.boolean(),
});

export type ModelFavorite = z.infer<typeof ModelFavoriteSchema>;
