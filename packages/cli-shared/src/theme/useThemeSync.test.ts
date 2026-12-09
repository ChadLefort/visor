import { afterEach, beforeEach, expect, it, vi } from 'bun:test';
import { setImmediate } from 'node:timers';

import { throttledReads } from './useThemeSync';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

const reads = () => {
  const finishers: (() => void)[] = [];

  return {
    read: () =>
      new Promise<void>((resolve) => {
        finishers.push(resolve);
      }),
    count: () => finishers.length,
    finish: async () => {
      finishers.at(-1)?.();
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    },
  };
};

it('reads once more after focus that came while a read was still running', async () => {
  const visor = reads();
  const { request } = throttledReads(visor.read);

  request();
  request();
  request();
  expect(visor.count()).toBe(1);

  vi.advanceTimersByTime(2500);
  await visor.finish();
  expect(visor.count()).toBe(2);
});

it('reads once the cooldown ends after focus that came during it', async () => {
  const visor = reads();
  const { request, stop } = throttledReads(visor.read);

  request();
  await visor.finish();

  vi.advanceTimersByTime(500);
  request();
  request();
  expect(visor.count()).toBe(1);

  vi.advanceTimersByTime(1500);
  expect(visor.count()).toBe(2);

  await visor.finish();
  vi.advanceTimersByTime(500);
  request();
  stop();
  vi.advanceTimersByTime(2000);
  expect(visor.count()).toBe(2);
});
