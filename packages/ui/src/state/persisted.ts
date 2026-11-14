import { createStore, type StoreApi } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';

import { indexedDbStorage } from './indexeddb';

export type PersistedOptions<T extends object> = {
  /** `visor:<feature>:<name>`. */
  key: string;
  defaults: T;
  /** Whether what was stored can be used. Anything else, like an older shape, gives the defaults. */
  accept: (value: unknown) => value is T;
  /** localStorage, read before the first paint, or IndexedDB for what's large or keeps growing. */
  storage?: 'local' | 'indexeddb';
};

export type PersistedStore<T extends object> = StoreApi<T> & {
  /** Reads what's stored again, as another window's write does. */
  rehydrate: () => Promise<void>;
  /** Back to the defaults, with nothing kept on the device, for what's done with, like a sent draft. */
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

// Whether the value is stored, since setItem keeps quiet about storage that's full or refused.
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

// What's read again keeps the parts that didn't change, so a selector for one setting gives the same
// value, and its component stays put, when another window changes a different one.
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

/**
 * A Zustand store kept on this device: read when it's made, written on every change, and read
 * again when another window changes it. What's stored is checked, so a bad or older value gives
 * the defaults rather than breaking the page.
 */
export const persistedStore = <T extends object>({
  key,
  defaults,
  accept,
  storage = 'local',
}: PersistedOptions<T>): PersistedStore<T> => {
  // What this copy last read or wrote, so a change can tell when another window wrote since.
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

  // IndexedDB answers later, so a read started before a change made here would undo it. A count of
  // changes made here tells a read whether it's still the latest.
  let edits = 0;
  let readFrom = 0;
  const stale = () => storage === 'indexeddb' && edits !== readFrom;

  const store = createStore<T>()(
    persist(() => defaults, {
      name: key,
      version: 1,
      storage: createJSONStorage(() => kept),
      // What's stored over the defaults, so a value another window dropped or cleared goes too.
      merge: (stored, current) => {
        if (stale()) return current;

        return keepEqual(current, accept(stored) ? { ...defaults, ...stored } : defaults) as T;
      },
    }),
  );

  // localStorage reads at once, so a read here has another window's write in by the time it returns.
  const catchUp = () => {
    if (storage === 'local' && localValue(key) !== seen) void store.persist.rehydrate();
  };

  const persisted: PersistedStore<T> = {
    ...store,
    // A change starts from what's stored, so it can't undo another window's change to another setting.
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

/**
 * The named stores back to their defaults, with nothing kept on the device. A store this page never
 * loaded, since its part of the app never ran here, is removed from wherever it's kept.
 */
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

/** Every persisted store back to its defaults, with nothing kept, so the next test starts clean. */
export const resetPersistedStores = () => {
  for (const store of stores.values()) store.clear();
};

/**
 * A script expression for what a local store holds, or null, for a head script that runs before
 * any module loads. Only this module knows how a store is kept.
 */
export const storedStateScript = (key: string) =>
  `(() => { try { const raw = localStorage.getItem(${JSON.stringify(key)}); return raw && raw.length < 262144 ? JSON.parse(raw)?.state ?? null : null; } catch { return null; } })()`;

/**
 * What's stored now, read again first if another window wrote since: for a change built on the
 * current value, since the copy here can be behind until that window's storage event arrives.
 */
export const latest = <T extends object>(store: PersistedStore<T>) => {
  catchUps.get(store)?.();

  return store.getState();
};

/** Calls `listener` when one part of a store changes, rather than on every change to it. */
export const subscribeTo = <T extends object, V>(
  store: StoreApi<T>,
  select: (state: T) => V,
  listener: (value: V) => void,
) =>
  store.subscribe((state, previous) => {
    const value = select(state);

    if (!Object.is(value, select(previous))) listener(value);
  });

/**
 * Whether each field that's there passes its check, for a store that groups a feature's settings.
 * One that's missing takes its default, so a field added later doesn't lose the rest.
 */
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
