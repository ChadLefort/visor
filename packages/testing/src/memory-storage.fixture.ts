import { beforeEach } from 'bun:test';

/** A localStorage that keeps what's in this map, and lists its keys as the browser's does. */
export const storageOver = (saved: Map<string, string>) => ({
  getItem: (key: string) => saved.get(key) ?? null,
  setItem: (key: string, value: string) => {
    saved.set(key, value);
  },
  removeItem: (key: string) => {
    saved.delete(key);
  },
  key: (index: number) => [...saved.keys()][index] ?? null,
  get length() {
    return saved.size;
  },
});

/** What `localStorage` was before a test replaced it, until `restoreStorage` puts it back. */
let replaced: { original: PropertyDescriptor | undefined } | undefined;

const installStorage = (saved: Map<string, string>) => {
  replaced ??= { original: Object.getOwnPropertyDescriptor(globalThis, 'localStorage') };

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: storageOver(saved),
  });
};

/** Puts back the `localStorage` a test replaced. The test preload runs it after every test. */
export const restoreStorage = () => {
  if (!replaced) return;

  if (replaced.original) Object.defineProperty(globalThis, 'localStorage', replaced.original);
  else Reflect.deleteProperty(globalThis, 'localStorage');

  replaced = undefined;
};

/** A fresh localStorage for each test in the file, with what's kept in it. */
export const memoryStorage = () => {
  const saved = new Map<string, string>();

  beforeEach(() => {
    saved.clear();
    installStorage(saved);
  });

  return saved;
};

let reloads = 0;

/**
 * localStorage holding these values, and a new copy of a module whose stores read it, as a reload
 * would. `load` imports the module with the query it's given.
 */
export const reloadWith = async <T>(
  entries: Record<string, string>,
  load: (query: string) => Promise<T>,
) => {
  const saved = new Map(Object.entries(entries));

  installStorage(saved);
  reloads += 1;

  return { saved, module: await load(`?reload=${reloads}`) };
};
