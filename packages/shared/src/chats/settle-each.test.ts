import { expect, it } from 'bun:test';

import { settleEach } from './settle-each';

it('keeps going past failures and names every one', async () => {
  const { done, failure } = await settleEach(
    ['a', 'b', 'c'],
    async (item) => {
      if (item !== 'b') throw new Error(`${item} is busy`);
    },
    (item) => item.toUpperCase(),
    "couldn't be removed",
  );

  expect(done).toEqual(['b']);
  expect(failure?.message).toBe("2 couldn't be removed: A (a is busy), C (c is busy).");
});
