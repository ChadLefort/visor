import { beforeEach } from 'bun:test';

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

let replaced: { original: PropertyDescriptor | undefined } | undefined;

const installStorage = (saved: Map<string, string>) => {
  replaced ??= { original: Object.getOwnPropertyDescriptor(globalThis, 'localStorage') };

  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    writable: true,
    value: storageOver(saved),
  });
};

export const restoreStorage = () => {
  if (!replaced) return;

  if (replaced.original) Object.defineProperty(globalThis, 'localStorage', replaced.original);
  else Reflect.deleteProperty(globalThis, 'localStorage');

  replaced = undefined;
};

export const memoryStorage = () => {
  const saved = new Map<string, string>();

  beforeEach(() => {
    saved.clear();
    installStorage(saved);
  });

  return saved;
};

let reloads = 0;

/** Re-imports a module with a cache-busting query against fresh localStorage entries. */
export const reloadWith = async <T>(
  entries: Record<string, string>,
  load: (query: string) => Promise<T>,
) => {
  const saved = new Map(Object.entries(entries));

  installStorage(saved);
  reloads += 1;

  return { saved, module: await load(`?reload=${reloads}`) };
};
