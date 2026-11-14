import { createStore, del, get, set } from 'idb-keyval';
import type { StateStorage } from 'zustand/middleware';

// The names it has always had, so what's already kept still reads.
const store = createStore('visor-state', 'state');

// Without IndexedDB, opening it throws rather than rejects.
const quietly = async <T>(act: () => Promise<T>) => {
  try {
    return await act();
  } catch {
    return undefined;
  }
};

/**
 * Key-value storage in IndexedDB, for what's too big or keeps growing for localStorage. It's async,
 * so a store kept here starts from its defaults and fills in a moment later. Without IndexedDB, as
 * in some private windows, it keeps nothing and the store just doesn't last past the page.
 */
export const indexedDbStorage: StateStorage = {
  getItem: async (name) => (await quietly(() => get<string>(name, store))) ?? null,
  setItem: async (name, value) => {
    await quietly(() => set(name, value, store));
  },
  removeItem: async (name) => {
    await quietly(() => del(name, store));
  },
};
