import { ModelReferenceSchema } from '@visor/shared/models/model-preferences';
import { WorkflowControlError } from '@visor/shared/responses';
import { count, eq } from 'drizzle-orm';
import * as z from 'zod/mini';

import type { OwnedStore } from '@/server/database/owned-store';
import { favorites } from '@/server/database/schema';

const LIMIT = 2048;

export type FavoriteRepository = {
  /** Every model the owner starred, as `provider/modelId`. */
  read: () => Promise<string[]>;
  /** Stars or unstars one model and answers with every favorite now. */
  set: (reference: string, favorite: boolean) => Promise<string[]>;
};

const full = () =>
  new WorkflowControlError('invalid-request', 'The favorite limit has been reached.');

/** The models the owner starred in a picker, kept in the database. */
export const createFavoriteRepository = ({
  db,
  access,
}: Pick<OwnedStore, 'db' | 'access'>): FavoriteRepository => {
  const read = () =>
    db
      .select({ reference: favorites.reference })
      .from(favorites)
      .orderBy(favorites.reference)
      .all()
      .map((row) => row.reference);

  return {
    read: () => access.run(read),
    set: (reference, favorite) =>
      access.run(() => {
        z.parse(ModelReferenceSchema, reference);
        db.transaction((tx) => {
          if (!favorite) {
            tx.delete(favorites).where(eq(favorites.reference, reference)).run();

            return;
          }

          const starred = tx
            .select({ reference: favorites.reference })
            .from(favorites)
            .where(eq(favorites.reference, reference))
            .get();

          if (starred) return;

          if ((tx.select({ total: count() }).from(favorites).get()?.total ?? 0) >= LIMIT)
            throw full();

          tx.insert(favorites).values({ reference }).run();
        });

        return read();
      }),
  };
};

export const createMemoryFavorites = (): FavoriteRepository => {
  const values = new Set<string>();

  return {
    read: async () => [...values],
    set: async (reference, favorite) => {
      z.parse(ModelReferenceSchema, reference);

      if (!favorite) values.delete(reference);
      else if (values.size >= LIMIT && !values.has(reference)) throw full();
      else values.add(reference);

      return [...values];
    },
  };
};
