import * as z from 'zod/mini';

import { indexedDbStorage } from './indexeddb';

const StoredSchema = z.object({ state: z.unknown() });

export const persistedSeed = (state: object) => JSON.stringify({ state, version: 1 });

export const storedState = async (key: string) => {
  const raw = await indexedDbStorage.getItem(key);

  return raw ? z.parse(StoredSchema, JSON.parse(raw)).state : undefined;
};
