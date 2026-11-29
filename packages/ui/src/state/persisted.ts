import { createStore, type StoreApi } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { indexedDbStorage } from './indexeddb';

export type PersistedOptions<T extends object> = {
  /** `visor:<feature>:<name>`. */
  key: string;
  defaults: T;
  accept: (value: unknown) => value is T;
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

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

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
const keepEqual = (before: unknown, after: unknown): unknown => {
  if (Object.is(before, after)) return before;

  if (Array.isArray(before) && Array.isArray(after)) {
    const items = after.map((item, index) => keepEqual(before[index], item));

    return items.length === before.length && items.every((item, index) => item === before[index])
      ? before
      : items;
  }

  if (!isObject(before) || !isObject(after)) return after;

  const entries = Object.entries(after).map(
    ([name, value]) => [name, keepEqual(before[name], value)] as const,
  );

  return entries.length === Object.keys(before).length &&
    entries.every(([name, value]) => value === before[name])
    ? before
    : Object.fromEntries(entries);
};

export const persistedStore = <T extends object>({
  key,
  defaults,
  accept,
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

        return keepEqual(current, accept(stored) ? { ...defaults, ...stored } : defaults) as T;
      },
    }),
  );

  // localStorage rehydration is synchronous, so another window's write is merged before the next setState.
  const catchUp = () => {
    if (storage === 'local' && localValue(key) !== seen) void store.persist.rehydrate();
  };

  const persisted: PersistedStore<T> = {
    ...store,
    setState: ((partial: T, replace?: boolean) => {
      edits += 1;
      catchUp();
      store.setState(partial, replace as false);
    }) as typeof store.setState,
    rehydrate: async () => {
      readFrom = edits;
      await store.persist.rehydrate();
    },
    clear: () => {
      store.setState(defaults, true);
      void store.persist.clearStorage();
    },
  };

  stores.set(key, persisted as PersistedStore<object>);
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

export const resetPersistedStores = () => {
  for (const store of stores.values()) store.clear();
};

/** Inline expression for pre-hydration <head> scripts to read a local store before modules load. */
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

export const hasFields = <T extends object>(
  value: unknown,
  checks: { [K in keyof T]?: (field: unknown) => boolean },
): value is T =>
  isObject(value) &&
  Object.entries(checks).every(
    ([name, check]) => !(name in value) || (typeof check === 'function' && check(value[name])),
  );

export const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';

export const isRecordOf = <T>(
  value: unknown,
  item: (entry: unknown) => entry is T,
): value is Record<string, T> => isObject(value) && Object.values(value).every(item);

export const isStringList = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((item) => typeof item === 'string');
