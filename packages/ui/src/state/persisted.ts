import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';
import { createStore } from 'zustand';
import type { StoreApi } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import type { StateStorage } from 'zustand/middleware';

import { indexedDbStorage } from './indexeddb';

export type PersistedOptions<T extends object> = {
  key: string;
  defaults: T;
  schema: z.core.$ZodType<Partial<NoInfer<T>>>;
  storage?: 'local' | 'indexeddb';
};

export type PersistedStore<T extends object> = StoreApi<T> & {
  rehydrate: () => Promise<void>;
  clear: () => void;
};

// Storage can be missing or refuse, as in a private window: then the choice lasts for the page.
const localValue = (name: string) => {
  try {
    return localStorage.getItem(name);
  } catch {
    return null;
  }
};

const removeLocal = (name: string) => {
  try {
    localStorage.removeItem(name);
  } catch {
    // Nothing to remove then.
  }
};

const saved = (name: string, value: string) => {
  try {
    localStorage.setItem(name, value);

    return true;
  } catch {
    return false;
  }
};

const channel =
  typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('visor:state');

const stores = new Map<string, PersistedStore<object>>();
const catchUps = new WeakMap<object, () => void>();

// localStorage tells other windows itself; IndexedDB writes go out on a channel instead.
const listen = () => {
  if (typeof window === 'undefined') return;

  window.addEventListener('storage', ({ key }) => {
    if (key) void stores.get(key)?.rehydrate();
  });
  channel?.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') void stores.get(data)?.rehydrate();
  });
};

listen();

const broadcasting = (base: StateStorage): StateStorage => ({
  ...base,
  setItem: async (name, value) => {
    await base.setItem(name, value);
    channel?.postMessage(name);
  },
  removeItem: async (name) => {
    await base.removeItem(name);
    channel?.postMessage(name);
  },
});

// Structural sharing keeps unchanged branches referentially equal so Zustand selectors don't re-render.
const sharedWith = (before: unknown, after: unknown): boolean => {
  if (Object.is(before, after)) return true;

  const keep = (parent: object, key: string | number, was: unknown, now: unknown) => {
    const same = sharedWith(was, now);

    if (same) Reflect.set(parent, key, was);

    return same;
  };

  if (Array.isArray(before) && Array.isArray(after)) {
    const same = after.map((item: unknown, index) => keep(after, index, before[index], item));

    return after.length === before.length && same.every(Boolean);
  }

  const was = z.safeParse(JsonObjectSchema, before);
  const now = z.safeParse(JsonObjectSchema, after);

  if (!was.success || !now.success || !(after instanceof Object)) return false;

  const same = Object.entries(now.data).map(([name, value]) =>
    keep(after, name, was.data[name], value),
  );

  return same.length === Object.keys(was.data).length && same.every(Boolean);
};

export const persistedStore = <T extends object>({
  key,
  defaults,
  schema,
  storage = 'local',
}: PersistedOptions<T>): PersistedStore<T> => {
  let seen: string | null = null;

  const local: StateStorage = {
    getItem: (name) => {
      seen = localValue(name);

      return seen;
    },
    setItem: (name, value) => {
      if (saved(name, value)) seen = value;
    },
    removeItem: (name) => {
      removeLocal(name);
      seen = localValue(name);
    },
  };

  const kept = storage === 'indexeddb' ? broadcasting(indexedDbStorage) : local;

  // Guard against stale async IndexedDB rehydrations overwriting newer local edits.
  let edits = 0;
  let readFrom = 0;
  const stale = () => storage === 'indexeddb' && edits !== readFrom;

  const store = createStore<T>()(
    persist(() => defaults, {
      name: key,
      version: 1,
      storage: createJSONStorage(() => kept),
      merge: (stored, current) => {
        if (stale()) return current;

        const read = z.safeParse(schema, stored);
        const next = structuredClone(read.success ? { ...defaults, ...read.data } : defaults);

        return sharedWith(current, next) ? current : next;
      },
    }),
  );

  // localStorage rehydration is synchronous, so another window's write is merged before the next setState.
  const catchUp = () => {
    if (storage === 'local' && localValue(key) !== seen) void store.persist.rehydrate();
  };

  const persisted: PersistedStore<T> = {
    ...store,
    setState: (partial: T, replace?: boolean) => {
      edits += 1;
      catchUp();

      if (replace) store.setState(partial, true);
      else store.setState(partial);
    },
    rehydrate: async () => {
      readFrom = edits;
      await store.persist.rehydrate();
    },
    clear: () => {
      store.setState(defaults, true);
      store.persist.clearStorage();
    },
  };

  stores.set(key, persisted);
  catchUps.set(persisted, catchUp);

  return persisted;
};

export const clearPersistedStores = (keys: readonly string[]) => {
  for (const key of keys) {
    const store = stores.get(key);

    if (store) store.clear();
    else {
      removeLocal(key);
      void indexedDbStorage.removeItem(key);
    }
  }
};

// fallow-ignore-next-line unused-export -- the test preload resets every registered store between tests; only this module reaches the registry
export const resetPersistedStores = () => {
  for (const store of stores.values()) store.clear();
};

export const storedStateScript = (key: string) =>
  `(() => { try { const raw = localStorage.getItem(${JSON.stringify(key)}); return raw && raw.length < 262144 ? JSON.parse(raw)?.state ?? null : null; } catch { return null; } })()`;

/**
 * Rehydrates from localStorage before reading so callers see writes from other windows even before
 * the browser's `storage` event arrives.
 */
export const latest = <T extends object>(store: PersistedStore<T>) => {
  catchUps.get(store)?.();

  return store.getState();
};

export const subscribeTo = <T extends object, V>(
  store: StoreApi<T>,
  select: (state: T) => V,
  listener: (value: V) => void,
) =>
  store.subscribe((state, previous) => {
    const value = select(state);

    if (!Object.is(value, select(previous))) listener(value);
  });
