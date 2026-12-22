type CacheOptions = {
  ttlMs?: number;
  maxEntries?: number;
  cacheErrors?: boolean;
  lastGood?: boolean;
  now?: () => number;
};

type Entry<Value> = { at: number; value: Promise<Value>; last?: { value: Value } };

export const createPromiseCache = <Key, Value>({
  ttlMs = Infinity,
  maxEntries = 1,
  cacheErrors = false,
  lastGood = false,
  now = Date.now,
}: CacheOptions = {}) => {
  const entries = new Map<Key, Entry<Value>>();

  return {
    read: (key: Key, load: () => Promise<Value>, refresh = false) => {
      const cached = entries.get(key);

      if (!refresh && cached && now() - cached.at < ttlMs) return cached.value;

      const entry: Entry<Value> = { at: now(), value: load(), last: cached?.last };

      entries.delete(key);
      entries.set(key, entry);

      if (entries.size > maxEntries) {
        const oldest = entries.keys().next();

        if (!oldest.done) entries.delete(oldest.value);
      }

      if (lastGood) {
        void entry.value.then(
          (value) => {
            entry.last = { value };
          },
          () => {},
        );
      }

      if (!cacheErrors) {
        void entry.value.catch(() => {
          if (entries.get(key) === entry) entries.delete(key);
        });
      }

      return entry.value;
    },
    last: (key: Key) => entries.get(key)?.last,
    forget: (key: Key) => {
      entries.delete(key);
    },
    clear: () => entries.clear(),
  };
};

export const memoPromise = <Value>(load: () => Promise<Value>, options?: CacheOptions) => {
  const cache = createPromiseCache<undefined, Value>(options);

  return Object.assign(() => cache.read(undefined, load), { clear: cache.clear });
};

export const within = <T>(read: Promise<T>, ms: number, missing: T) => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  return Promise.race([
    read,
    new Promise<T>((resolve) => {
      timer = setTimeout(() => resolve(missing), ms);
    }),
  ]).finally(() => clearTimeout(timer));
};

const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error
    ? signal.reason
    : new Error(typeof signal.reason === 'string' ? signal.reason : 'Aborted');

export const abortable = <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) return promise;

  if (signal.aborted) {
    void promise.catch(() => {
      // The caller already receives the abort; observe a later producer rejection.
    });

    return Promise.reject(abortReason(signal));
  }

  return new Promise((resolve, reject) => {
    const abort = () => reject(abortReason(signal));

    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
};
