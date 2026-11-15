import { type ChosenModels, ChosenModelsSchema } from '@visor/shared/models/model-preferences';
import * as z from 'zod/mini';

import type { OwnedStore } from '@/server/database/owned-store';
import { chosenModels } from '@/server/database/schema';

export type ChosenModelRepository = {
  /** The providers the owner narrowed and the models each offers, or undefined before a choice. */
  read: () => Promise<ChosenModels | undefined>;
  /** Replaces the whole choice; an empty one still counts, offering every model. */
  write: (chosen: ChosenModels) => Promise<void>;
};

const parseStored = (value: string) => {
  const parsed = z.safeParse(ChosenModelsSchema, JSON.parse(value));

  if (!parsed.success) throw new Error('The chosen models in the database are unreadable.');

  return parsed.data;
};

/** Which models the pickers offer, kept in the database as one choice. */
export const createChosenModelRepository = ({
  db,
  access,
}: Pick<OwnedStore, 'db' | 'access'>): ChosenModelRepository => ({
  read: () =>
    access.run(() => {
      const row = db.select({ chosen: chosenModels.chosen }).from(chosenModels).get();

      return row ? parseStored(row.chosen) : undefined;
    }),
  write: (chosen) =>
    access.run(() => {
      const value = JSON.stringify(z.parse(ChosenModelsSchema, chosen));

      db.insert(chosenModels)
        .values({ singleton: 1, chosen: value })
        .onConflictDoUpdate({ target: chosenModels.singleton, set: { chosen: value } })
        .run();
    }),
});

export const createMemoryChosenModels = (): ChosenModelRepository => {
  let saved: ChosenModels | undefined;

  return {
    read: async () => saved && structuredClone(saved),
    write: async (chosen) => {
      saved = structuredClone(z.parse(ChosenModelsSchema, chosen));
    },
  };
};
