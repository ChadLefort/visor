import { expect, it, jest, mock, spyOn } from 'bun:test';

import { BACKGROUND_CONTEXT, withAbortSignal } from '@earendil-works/chord/context';

import { createCiReadCache } from './ci-read-cache';

it('close drains cancelled producers even after their last caller evicts the cache entry', async () => {
  const cache = createCiReadCache<string>(1000, 10000);
  const entered = Promise.withResolvers<void>();
  const cleaning = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const controller = new AbortController();
  let cleaned = false;

  const result = cache(
    'key',
    withAbortSignal(controller.signal, BACKGROUND_CONTEXT),
    async (signal) => {
      entered.resolve();
      await new Promise<void>((resolve) =>
        signal.addEventListener('abort', () => resolve(), { once: true }),
      );
      cleaning.resolve();
      await release.promise;
      cleaned = true;
      signal.throwIfAborted();

      return 'not returned';
    },
  ).then(
    () => undefined,
    (error: unknown) => error,
  );

  await entered.promise;
  controller.abort(new DOMException('Caller cancelled.', 'AbortError'));
  await cleaning.promise;
  expect(await result).toMatchObject({ name: 'AbortError' });
  let closed = false;

  const closing = cache.close().then(() => {
    closed = true;
  });

  await Promise.resolve();
  expect(closed).toBe(false);
  expect(cleaned).toBe(false);
  release.resolve();
  await closing;
  expect(cleaned).toBe(true);
  expect(closed).toBe(true);
  await expect(cache('key', BACKGROUND_CONTEXT, async () => 'never')).rejects.toMatchObject({
    name: 'AbortError',
  });
});

it('bounds cached log memory without refusing an oversized read', async () => {
  const cache = createCiReadCache<string>(15_000, 10_000, {
    maxSize: 10,
    sizeOf: (value) => value.length,
  });

  let reads = 0;

  const load = async () => {
    reads++;

    return '123456';
  };

  expect(await cache('one', BACKGROUND_CONTEXT, load)).toBe('123456');
  await cache('two', BACKGROUND_CONTEXT, load);
  await cache('one', BACKGROUND_CONTEXT, load);
  expect(reads).toBe(3);

  const large = 'x'.repeat(20);

  expect(await cache('large', BACKGROUND_CONTEXT, async () => large)).toBe(large);
  await cache.close();
});

it('reuses a settled read until it is refreshed or expires', async () => {
  // lru-cache dates entries by performance.now, which fake timers leave alone.
  jest.useFakeTimers();
  spyOn(performance, 'now').mockImplementation(() => Date.now());

  const cache = createCiReadCache<string>(40, 10000);
  const signal = new AbortController().signal;
  let loads = 0;
  const load = async () => `read ${++loads}`;

  try {
    expect(await cache('key', BACKGROUND_CONTEXT, load)).toBe('read 1');
    expect(await cache('key', withAbortSignal(signal, BACKGROUND_CONTEXT), load)).toBe('read 1');
    expect(await cache('key', BACKGROUND_CONTEXT, load, true)).toBe('read 2');
    jest.advanceTimersByTime(39);
    expect(await cache('key', BACKGROUND_CONTEXT, load)).toBe('read 2');
    jest.advanceTimersByTime(2);
    expect(await cache('key', BACKGROUND_CONTEXT, load)).toBe('read 3');
    await cache.close();
  } finally {
    jest.useRealTimers();
    mock.restore();
  }
});

it('shares one read between callers and keeps it going while any of them waits', async () => {
  const cache = createCiReadCache<string>(1000, 10000);
  const release = Promise.withResolvers<void>();
  const first = new AbortController();
  let loads = 0;

  const load = async (signal: AbortSignal) => {
    loads++;
    await release.promise;
    signal.throwIfAborted();

    return 'shared';
  };

  const leaving = cache('key', withAbortSignal(first.signal, BACKGROUND_CONTEXT), load).catch(
    (error: unknown) => error,
  );

  const staying = cache('key', BACKGROUND_CONTEXT, load);

  first.abort(new DOMException('Caller cancelled.', 'AbortError'));
  expect(await leaving).toMatchObject({ name: 'AbortError' });
  release.resolve();
  expect(await staying).toBe('shared');
  expect(loads).toBe(1);
  await cache.close();
});
