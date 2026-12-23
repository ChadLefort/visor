import * as z from 'zod/mini';

export const NEW_TAB_SECTIONS = [
  { id: 'favorites', name: 'Favorites', about: 'Sites you starred' },
  {
    id: 'proxied',
    name: 'Proxied',
    about: "Servers behind Visor's .localhost proxy",
    whenOff: 'Off: they show under Localhost by port',
  },
  { id: 'localhost', name: 'Localhost', about: 'Servers answering on a port' },
  { id: 'recent', name: 'Recent', about: 'Pages you opened lately' },
] as const satisfies readonly { id: string; name: string; about: string; whenOff?: string }[];

export type NewTabSectionId = (typeof NEW_TAB_SECTIONS)[number]['id'];

export const NewTabSectionSchema = z.object({
  id: z.enum(NEW_TAB_SECTIONS.map(({ id }) => id)),
  on: z.boolean(),
});

export type NewTabSection = z.infer<typeof NewTabSectionSchema>;

export const NewTabSectionsSchema = z.array(NewTabSectionSchema).check(
  z.maxLength(NEW_TAB_SECTIONS.length),
  z.refine(
    (sections) => new Set(sections.map(({ id }) => id)).size === sections.length,
    'Each section shows once.',
  ),
);

export const newTabSectionsOf = (value: unknown): NewTabSection[] => {
  const saved = new Map<NewTabSectionId, NewTabSection>();

  for (const item of Array.isArray(value) ? value : []) {
    const parsed = z.safeParse(NewTabSectionSchema, item);

    if (parsed.success && !saved.has(parsed.data.id)) saved.set(parsed.data.id, parsed.data);
  }

  return [
    ...saved.values(),
    ...NEW_TAB_SECTIONS.filter(({ id }) => !saved.has(id)).map(({ id }) => ({ id, on: true })),
  ];
};

export const MAX_FAVORITES = 24;
export const MAX_FAVORITE_TITLE = 200;
export const MAX_FAVORITE_ADDRESS = 2048;

const FavoriteAddressSchema = z
  .string()
  .check(z.maxLength(MAX_FAVORITE_ADDRESS), z.regex(/^https?:\/\/[^\s/?#]/i));

export const FavoriteSchema = z.object({
  url: FavoriteAddressSchema,
  title: z.string().check(z.maxLength(MAX_FAVORITE_TITLE)),
  icon: z.optional(FavoriteAddressSchema),
});

export type Favorite = z.infer<typeof FavoriteSchema>;

export const samePage = (address: string) => address.replace(/\/$/, '');

export const FavoritesSchema = z.array(FavoriteSchema).check(
  z.maxLength(MAX_FAVORITES),
  z.refine(
    (favorites) => new Set(favorites.map(({ url }) => samePage(url))).size === favorites.length,
    'Each page is a favorite once.',
  ),
);

export const favoritesOf = (value: unknown): Favorite[] => {
  const pages = new Map<string, Favorite>();

  for (const item of Array.isArray(value) ? value : []) {
    const parsed = z.safeParse(FavoriteSchema, item);

    if (parsed.success && !pages.has(samePage(parsed.data.url))) {
      pages.set(samePage(parsed.data.url), parsed.data);
    }
  }

  return [...pages.values()].slice(0, MAX_FAVORITES);
};

export const isFavorite = (favorites: readonly Favorite[], url: string) =>
  favorites.some((favorite) => samePage(favorite.url) === samePage(url));

export const toggledFavorite = (
  favorites: readonly Favorite[],
  { url, title, icon }: Favorite,
): Favorite[] | undefined => {
  if (isFavorite(favorites, url)) {
    return favorites.filter((favorite) => samePage(favorite.url) !== samePage(url));
  }

  const added = z.safeParse(FavoriteSchema, {
    url,
    title: title.trim().slice(0, MAX_FAVORITE_TITLE),
    ...(icon && z.safeParse(FavoriteAddressSchema, icon).success ? { icon } : {}),
  });

  return added.success && favorites.length < MAX_FAVORITES ? [...favorites, added.data] : undefined;
};
