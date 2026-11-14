import type { Context } from '@earendil-works/chord/context';
import { LRUCache } from 'lru-cache';

export const abortable = <T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> => {
  if (!signal) return promise;

  if (signal.aborted) {
    void promise.catch(() => {
      // The caller already receives the abort; observe a later producer rejection.
    });

    return Promise.reject(signal.reason);
  }

  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);

    signal.addEventListener('abort', abort, { once: true });
    promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
};

const MAX_ENTRIES = 64;

type Flight<T> = {
  promise: Promise<T>;
  controller: AbortController;
  waiters: number;
};

// Reads in flight stay out of the LRU, since evicting one would cancel it for everyone waiting.
type CacheState<T> = {
  settled: LRUCache<string, Promise<T>>;
  flights: Map<string, Flight<T>>;
  producers: Set<Promise<T>>;
  closed: boolean;
  deadlineMs: number;
  sizeOf?: (value: T) => number;
};

type Load<T> = (signal: AbortSignal) => Promise<T>;

const startFlight = <T>(cache: CacheState<T>, key: string, load: Load<T>): Flight<T> => {
  if (cache.flights.size >= MAX_ENTRIES)
    throw new Error('CI observation concurrency limit reached.');

  const controller = new AbortController();

  const timer = setTimeout(
    () => controller.abort(new DOMException('CI observation deadline exceeded.', 'TimeoutError')),
    cache.deadlineMs,
  );

  const producer = Promise.resolve().then(() => {
    controller.signal.throwIfAborted();

    return load(controller.signal);
  });

  cache.producers.add(producer);
  producer.then(
    () => cache.producers.delete(producer),
    () => cache.producers.delete(producer),
  );

  const flight: Flight<T> = {
    promise: abortable(producer, controller.signal),
    controller,
    waiters: 0,
  };

  // Settles before any waiter resumes, so the last one leaving doesn't cancel a finished read.
  const settle = (size?: number) => {
    clearTimeout(timer);

    if (cache.flights.get(key) !== flight) return;

    cache.flights.delete(key);

    if (!controller.signal.aborted)
      cache.settled.set(key, flight.promise, size === undefined ? undefined : { size });
  };

  flight.promise.then(
    (value) => settle(cache.sizeOf?.(value)),
    () => settle(cache.sizeOf ? 1 : undefined),
  );
  cache.flights.set(key, flight);

  return flight;
};

const read = async <T>(
  cache: CacheState<T>,
  key: string,
  context: Context,
  load: Load<T>,
  refresh: boolean,
): Promise<T> => {
  context.abortSignal?.throwIfAborted();

  if (cache.closed) throw new DOMException('CI observation service closed.', 'AbortError');

  if (refresh) cache.settled.delete(key);

  const done = cache.settled.get(key);

  if (done) return structuredClone(await abortable(done, context.abortSignal));

  const flight = cache.flights.get(key) ?? startFlight(cache, key, load);

  flight.waiters++;

  try {
    return structuredClone(await abortable(flight.promise, context.abortSignal));
  } finally {
    flight.waiters--;

    if (flight.waiters === 0 && cache.flights.get(key) === flight) {
      cache.flights.delete(key);
      flight.controller.abort(new DOMException('CI observation cancelled.', 'AbortError'));
    }
  }
};

const close = async <T>(cache: CacheState<T>) => {
  cache.closed = true;

  const pending = [...cache.flights.values()];

  cache.flights.clear();
  cache.settled.clear();

  for (const flight of pending)
    flight.controller.abort(new DOMException('CI observation service closed.', 'AbortError'));

  await Promise.allSettled([...pending.map((flight) => flight.promise), ...cache.producers]);
};

export const createCiReadCache = <T>(
  ttlMs: number,
  deadlineMs: number,
  budget?: { maxSize: number; sizeOf: (value: T) => number },
) => {
  const cache: CacheState<T> = {
    settled: new LRUCache({
      max: MAX_ENTRIES,
      ttl: ttlMs,
      ...(budget ? { maxSize: budget.maxSize } : {}),
    }),
    flights: new Map(),
    producers: new Set(),
    closed: false,
    deadlineMs,
    sizeOf: budget?.sizeOf,
  };

  return Object.assign(
    (key: string, context: Context, load: Load<T>, refresh = false): Promise<T> =>
      read(cache, key, context, load, refresh),
    { close: () => close(cache) },
  );
};
