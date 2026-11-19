import { afterEach, expect, test, vi } from 'bun:test';

import { run } from './tools';

afterEach(() => vi.useRealTimers());

test('a caller signal keeps the timeout', async () => {
  vi.useFakeTimers();

  const running = run(['sleep', '2'], undefined, new AbortController().signal);

  vi.advanceTimersByTime(120_000);

  await expect(running).rejects.toThrow();
});
