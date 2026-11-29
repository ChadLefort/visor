import { expect, test } from 'bun:test';

import { createPromiseCache, memoPromise } from './promises';

test('TTL starts at read time, shares promises and expires at the boundary', async () => {
  let now = 0;
  let reads = 0;
  const cache = createPromiseCache<string, number>({ ttlMs: 10, maxEntries: 2, now: () => now });
  const load = async () => ++reads;
  const first = cache.read('a', load);

  expect(cache.read('a', load)).toBe(first);
  expect(await cache.read('b', load)).toBe(2);
  now = 9;
  expect(cache.read('a', load)).toBe(first);
  now = 10;
  expect(await cache.read('a', load)).toBe(3);
  expect(await cache.read('a', load, true)).toBe(4);
  cache.clear();
  expect(await cache.read('a', load)).toBe(5);
});

test('rejection retries by default, and an old rejection cannot clear a refreshed read', async () => {
  const cache = createPromiseCache<string, number>();
  const failed = Promise.withResolvers<number>();
  const first = cache.read('a', () => failed.promise);
  const fresh = cache.read('a', async () => 2, true);

  failed.reject(new Error('old'));
  await expect(first).rejects.toThrow('old');
  expect(cache.read('a', async () => 3)).toBe(fresh);
  cache.clear();
  await expect(
    cache.read('a', async () => {
      throw new Error('retry');
    }),
  ).rejects.toThrow('retry');
  expect(await cache.read('a', async () => 4)).toBe(4);
});

test('callers can retain errors and keep only their latest key', async () => {
  const cache = createPromiseCache<string, number>({ cacheErrors: true });

  const failed = cache.read('a', async () => {
    throw new Error('kept');
  });

  await expect(failed).rejects.toThrow('kept');
  expect(cache.read('a', async () => 2)).toBe(failed);
  await cache.read('b', async () => 2);
  expect(await cache.read('a', async () => 3)).toBe(3);
});

test('memoized initialization shares success and can reset after a rejected credential', async () => {
  let reads = 0;

  const read = memoPromise(async () => {
    if (++reads === 1) throw new Error('missing');

    return reads;
  });

  await expect(read()).rejects.toThrow('missing');

  const success = read();

  expect(await success).toBe(2);
  expect(read()).toBe(success);
  read.clear();
  expect(await read()).toBe(3);
});

test('lastGood keeps the last answer through a failed reread', async () => {
  let time = 0;

  const cache = createPromiseCache<string, number>({
    ttlMs: 10,
    cacheErrors: true,
    lastGood: true,
    now: () => time,
  });

  expect(cache.last('key')).toBeUndefined();
  expect(await cache.read('key', async () => 1)).toBe(1);
  expect(cache.last('key')).toEqual({ value: 1 });

  time = 10;
  await expect(
    cache.read('key', async () => {
      throw new Error('down');
    }),
  ).rejects.toThrow();
  expect(cache.last('key')).toEqual({ value: 1 });

  time = 20;
  expect(await cache.read('key', async () => 2)).toBe(2);
  expect(cache.last('key')).toEqual({ value: 2 });
});
