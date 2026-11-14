import * as z from 'zod/mini';

const reference = (value: string) => {
  if (/\p{Cc}/u.test(value)) return false;

  const slash = value.indexOf('/');
  const provider = value.slice(0, slash);
  const modelId = value.slice(slash + 1);

  return (
    slash > 0 &&
    provider.length <= 100 &&
    provider.trim() === provider &&
    modelId.length > 0 &&
    modelId.length <= 200 &&
    modelId.trim() === modelId
  );
};

/** `provider/modelId`, as favorites name a model. */
export const ModelReferenceSchema = z.string().check(z.refine(reference));

export const ModelPickerPreferencesSchema = z.object({
  profile: z.enum(['personal', 'work']),
  favorites: z.array(ModelReferenceSchema).check(
    z.maxLength(4096),
    z.refine((favorites) => new Set(favorites).size === favorites.length),
  ),
  filter: z.enum(['pi-model-switcher', 'unrestricted']),
});

export type ModelPickerPreferences = z.infer<typeof ModelPickerPreferencesSchema>;

/**
 * What starring a model answers with: the profile's favorites now, as `provider/modelId`, some of
 * which a given list may not show.
 */
export const ModelFavoritesSchema = z.object({
  favorites: z.array(ModelReferenceSchema).check(z.maxLength(8192)),
});

export type ModelFavorites = z.infer<typeof ModelFavoritesSchema>;

/** A provider, model or profile name: up to `max` characters, trimmed, with no control characters. */
export const identifier = (max: number) =>
  z.string().check(
    z.minLength(1),
    z.maxLength(max),
    z.refine((value) => value.trim() === value && !/\p{Cc}/u.test(value)),
  );

export const isIdentifier = (value: unknown, max: number): value is string =>
  z.safeParse(identifier(max), value).success;

/** Starring or unstarring a model in the picker. */
export const ModelFavoriteSchema = z.strictObject({
  provider: identifier(100).check(z.refine((value) => !value.includes('/'))),
  modelId: identifier(200),
  favorite: z.boolean(),
});

export type ModelFavorite = z.infer<typeof ModelFavoriteSchema>;
