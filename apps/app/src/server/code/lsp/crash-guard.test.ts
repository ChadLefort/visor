import { afterEach, expect, it, setSystemTime } from 'bun:test';

import { createCrashGuard } from './crash-guard';

afterEach(() => {
  setSystemTime();
});

it('gives up on a server that keeps dying soon after starting, for a while', () => {
  const now = 1_000_000;
  const guard = createCrashGuard();

  setSystemTime(now);
  guard.exited('rust', now - 1000);
  guard.exited('rust', now - 1000);
  expect(guard.keepsStopping('rust')).toBe(false);

  guard.exited('rust', now - 1000);
  expect(guard.keepsStopping('rust')).toBe(true);
  expect(guard.keepsStopping('go')).toBe(false);

  setSystemTime(now + 6 * 60_000);
  expect(guard.keepsStopping('rust')).toBe(false);
});

it('doesn’t count one that ran for a good while first', () => {
  const now = 1_000_000;
  const guard = createCrashGuard();

  setSystemTime(now);

  for (let times = 0; times < 5; times += 1) guard.exited('rust', now - 10 * 60_000);

  expect(guard.keepsStopping('rust')).toBe(false);
});
