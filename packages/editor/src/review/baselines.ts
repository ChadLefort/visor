import { del, get, promisifyRequest, type UseStore } from 'idb-keyval';

import { splitLines } from '../git/lines';

const DATABASE = 'visor-file-baselines';
const STORE = 'baselines';
// Plenty of files to come back to, and a whole file each, so not without end.
const MAX_FILES = 200;

type Baseline = { key: string; text: string; at: number };

// Where nothing can be kept, like a private window, it lasts until the page goes.
const inMemory = new Map<string, string>();
let opening: Promise<IDBDatabase> | undefined;

// Each file is kept under its own `key`, with an index on when, which idb-keyval's own stores
// don't have. So the database opens here as it always has, and idb-keyval works on it.
const openDatabase = () => {
  opening ??= (async () => {
    const request = indexedDB.open(DATABASE, 1);

    request.onupgradeneeded = () =>
      request.result.createObjectStore(STORE, { keyPath: 'key' }).createIndex('at', 'at');

    return promisifyRequest(request);
  })();

  return opening;
};

const baselines: UseStore = async (mode, callback) =>
  callback((await openDatabase()).transaction(STORE, mode).objectStore(STORE));

const pruned = (store: IDBObjectStore) => {
  const counting = store.count();

  counting.onsuccess = () => {
    let extra = counting.result - MAX_FILES;

    if (extra <= 0) return;

    const oldest = store.index('at').openCursor();

    oldest.onsuccess = () => {
      if (!oldest.result || extra <= 0) return;

      oldest.result.delete();
      extra -= 1;
      oldest.result.continue();
    };
  };
};

/** The text you last looked at in a file, on this device, kept outside the page's memory. */
export const readBaseline = async (key: string) => {
  try {
    return inMemory.get(key) ?? (await get<Baseline>(key, baselines))?.text;
  } catch {
    // Without storage, like a private window, there's no baseline, so the file opens as it is.
    return undefined;
  }
};

export const writeBaseline = async (key: string, text: string) => {
  try {
    await baselines('readwrite', (store) => {
      store.put({ key, text, at: Date.now() } satisfies Baseline);
      pruned(store);

      return promisifyRequest(store.transaction);
    });
    inMemory.delete(key);
  } catch {
    // Without storage it's kept until the page goes.
    inMemory.set(key, text);
  }
};

export const forgetBaseline = async (key: string) => {
  inMemory.delete(key);

  try {
    await del(key, baselines);
  } catch {
    // Then it compares with old text the next time it opens, which Accept all clears.
  }
};

// The last revision Visor wrote of each file. It stays Visor's own however often it's asked (a
// split asks twice), until a different revision shows up, so a later revert to it is still news.
const ownWrites = new Map<string, string>();

/** A file Visor itself just wrote from elsewhere, like a rename or a replace, which isn't news. */
export const noteOwnWrite = (
  key: string,
  { revision, text }: { revision: string; text: string },
) => {
  ownWrites.set(key, revision);
  // With plain newlines, as an open file's text has them.
  void writeBaseline(key, splitLines(text).join('\n'));
};

/** Whether this is a revision Visor wrote itself. */
export const isOwnWrite = (key: string, revision: string) => {
  const own = ownWrites.get(key);

  if (own === revision) return true;

  if (own !== undefined) ownWrites.delete(key);

  return false;
};
