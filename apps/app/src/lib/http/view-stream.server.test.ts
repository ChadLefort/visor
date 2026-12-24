import { afterEach, expect, setSystemTime, test, vi } from 'bun:test';

import { viewStream } from './view-stream.server';

const GAP_MS = 150;
const REFRESH_MS = 5000;

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();

  vi.useRealTimers();
  setSystemTime();
});

const openView = async (read: () => Promise<unknown> = async () => ({})) => {
  let now = Date.now();
  let commits = 0;
  let wake = () => {};
  let values = 0;
  const reads = new Set<Promise<void>>();

  vi.useFakeTimers();
  setSystemTime(new Date(now));

  const response = viewStream(
    { streams: new Set(), reads },
    new Request('http://localhost/events'),
    {
      event: 'view',
      value: () => {
        values++;

        return read();
      },
      authorized: async () => true,
      gapMs: GAP_MS,
      commits: () => commits,
      wake: (woken) => {
        wake = woken;

        return () => {
          wake = () => {};
        };
      },
    },
  );

  const reader = response.body?.getReader();

  const drain = async () => {
    while (!(await reader?.read())?.done);
  };

  const drained = drain();

  cleanups.push(async () => {
    await reader?.cancel();
    await drained;
  });

  const settle = () => Promise.all(reads);

  await settle();

  return {
    settle,
    values: () => values,
    commit: () => {
      commits++;
      wake();
    },
    pass: async (ms: number) => {
      now += ms;
      setSystemTime(new Date(now));
      vi.advanceTimersByTime(ms);
      await settle();
    },
  };
};

test('reads only on opening and to refresh while nothing happens', async () => {
  const view = await openView();

  for (let at = 0; at < REFRESH_MS - 100; at += 100) await view.pass(100);

  expect(view.values()).toBe(1);
  await view.pass(100);
  expect(view.values()).toBe(2);
});

test('reads once for a commit or a burst of them, without waiting out the gap', async () => {
  const view = await openView();

  await view.pass(1000);
  view.commit();
  await view.pass(30);
  expect(view.values()).toBe(2);

  await view.pass(1000);

  for (let commit = 0; commit < 8; commit++) {
    view.commit();
    await view.pass(3);
  }

  await view.pass(30);
  expect(view.values()).toBe(3);
  await view.pass(1000);
  expect(view.values()).toBe(3);
});

test('reads no more often than its gap however often it wakes', async () => {
  const view = await openView();

  for (let at = 0; at < 3000; at += 10) {
    view.commit();
    await view.pass(10);
  }

  expect(view.values()).toBeGreaterThan(10);
  expect(view.values()).toBeLessThanOrEqual(3000 / GAP_MS + 1);
});

test('reads again for a commit that lands during a read', async () => {
  const held = Promise.withResolvers<void>();
  let holding = false;

  const view = await openView(async () => {
    if (holding) await held.promise;

    return {};
  });

  await view.pass(1000);
  holding = true;
  view.commit();

  const reading = view.pass(30);

  view.commit();
  held.resolve();
  await reading;
  expect(view.values()).toBe(2);
  await view.pass(GAP_MS);
  expect(view.values()).toBe(3);
});
