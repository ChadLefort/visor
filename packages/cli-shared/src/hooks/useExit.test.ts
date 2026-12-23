import { expect, test } from 'bun:test';

import { holdableExit } from './useExit';

const openExit = () => {
  const said: string[] = [];
  let closed = 0;

  const exit = holdableExit(
    async () => {
      closed += 1;
    },
    (text) => said.push(text),
  );

  return { ...exit, said, closed: () => closed };
};

test('leaving waits for what holds it, and says why', async () => {
  const { exit, hold, said, closed } = openExit();
  const { promise, resolve } = Promise.withResolvers<void>();

  hold({ says: 'The cake is in the oven.', finish: () => promise });

  const leaving = exit();

  expect(said).toEqual(['The cake is in the oven.']);
  expect(closed()).toBe(0);
  resolve();
  await leaving;
  expect(closed()).toBe(1);
});

test('leaving a second time does not wait', async () => {
  const { exit, hold, closed } = openExit();

  hold({ says: 'Waiting.', finish: () => new Promise(() => {}) });
  void exit();
  await exit();
  expect(closed()).toBe(1);
});

test('work that ended holds nothing', async () => {
  const { exit, hold, said, closed } = openExit();

  hold({ says: 'Waiting.', finish: () => new Promise(() => {}) })();
  await exit();
  expect(said).toEqual([]);
  expect(closed()).toBe(1);
});
