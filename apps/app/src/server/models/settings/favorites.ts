import { eq } from 'drizzle-orm';

import type { OwnedStore } from '@/server/database/owned-store';
import { favorites } from '@/server/database/schema';

import { type FavoriteOverride, readFavoriteOverrides } from './model-preferences';

export type FavoriteRepository = {
  read: (profile: 'personal' | 'work') => Promise<FavoriteOverride[]>;
  write: (profile: 'personal' | 'work', values: FavoriteOverride[]) => Promise<void>;
};

/** The models the owner starred or unstarred in the picker, per profile, kept in the database. */
export const createFavoriteRepository = ({
  db,
  access,
}: Pick<OwnedStore, 'db' | 'access'>): FavoriteRepository => ({
  read: (profile) =>
    access.run(() =>
      readFavoriteOverrides(
        db
          .select({ key: favorites.reference, favorite: favorites.favorite })
          .from(favorites)
          .where(eq(favorites.profile, profile))
          .all(),
      ),
    ),
  write: (profile, values) =>
    access.run(() => {
      const next = readFavoriteOverrides(values);

      db.transaction((tx) => {
        tx.delete(favorites).where(eq(favorites.profile, profile)).run();

        for (const value of next)
          tx.insert(favorites)
            .values({ profile, reference: value.key, favorite: value.favorite })
            .run();
      });
    }),
});

export const createMemoryFavorites = (): FavoriteRepository => {
  const values: Record<'personal' | 'work', FavoriteOverride[]> = { personal: [], work: [] };

  return {
    read: async (profile) => structuredClone(values[profile]),
    write: async (profile, next) => {
      values[profile] = readFavoriteOverrides(next);
    },
  };
};
