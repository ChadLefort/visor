import { afterEach, expect, jest, test } from 'bun:test';

import { run } from './tools';

afterEach(() => jest.useRealTimers());

test('a caller signal keeps the timeout', async () => {
  jest.useFakeTimers();

  const running = run(['sleep', '2'], undefined, new AbortController().signal);

  jest.advanceTimersByTime(120_000);

  await expect(running).rejects.toThrow();
});
