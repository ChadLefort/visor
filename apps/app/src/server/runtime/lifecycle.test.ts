import { expect, test } from 'bun:test';

import { createLifecycle } from './lifecycle';

test('services close first, newest first, and one that fails stops nothing else', async () => {
  const lifecycle = createLifecycle();
  const closed: string[] = [];
  const slow = Promise.withResolvers<void>();

  lifecycle.closesAfterServices(() => closed.push('models'));
  lifecycle.closes(async () => {
    await slow.promise;
    closed.push('oldest');
  });
  lifecycle.closes(() => {
    throw new Error('Stuck.');
  });
  lifecycle.closesAfterServices(() => closed.push('runtime'));
  lifecycle.closes(() => closed.push('newest'));

  const closing = lifecycle.close();

  expect(lifecycle.isClosing()).toBe(true);
  expect(lifecycle.close()).toBe(closing);
  expect(closed).toEqual(['newest']);
  slow.resolve();
  await closing;
  expect(closed).toEqual(['newest', 'oldest', 'runtime', 'models']);
});

test('a runtime that can’t drain fails the close', async () => {
  const lifecycle = createLifecycle();

  lifecycle.closesAfterServices(async () => {
    throw new Error('Still running.');
  });
  await expect(lifecycle.close()).rejects.toThrow('Still running.');
});
