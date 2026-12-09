import { expect, test } from 'bun:test';

import { createKeyedRateLimit } from './rate-limit';

test('each key gets its own count over the last minute, which forgetting resets', () => {
  let time = 0;
  const limit = createKeyedRateLimit({ limit: 2, now: () => time });

  expect([limit.take('a'), limit.take('a'), limit.take('a')]).toEqual([true, true, false]);
  expect(limit.full('a')).toBe(true);
  expect(limit.take('b')).toBe(true);

  limit.forget('a');
  expect(limit.take('a')).toBe(true);

  time += 30_000;
  expect([limit.take('b'), limit.take('b')]).toEqual([true, false]);

  time += 30_000;
  expect([limit.take('b'), limit.take('b')]).toEqual([true, false]);
  expect(limit.full('a')).toBe(false);
});
