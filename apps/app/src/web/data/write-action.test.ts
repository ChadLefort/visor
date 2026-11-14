import { expect, mock, test } from 'bun:test';

import { MutationObserver, QueryClient } from '@tanstack/react-query';

import { writeAction } from './write-action';

test('success work finishes even after navigation removes the mutation observer', async () => {
  const reply = Promise.withResolvers<string>();
  const finished = Promise.withResolvers<string>();

  const mutation = new MutationObserver(new QueryClient(), {
    mutationFn: (_input: number) => reply.promise,
  });

  const unsubscribe = mutation.subscribe(() => {});
  const submit = writeAction((input: number) => mutation.mutate(input));

  expect(submit(7, (result) => finished.resolve(result))).toBeUndefined();
  unsubscribe();
  reply.resolve('saved');
  expect(await finished.promise).toBe('saved');
});

test('failure stays on the mutation and never runs success work or rejects the event handler', async () => {
  const error = new Error('Write refused');

  const mutation = new MutationObserver(new QueryClient(), {
    mutationFn: async (_input: number): Promise<string> => {
      throw error;
    },
  });

  const success = mock();
  const settled = Promise.withResolvers<void>();

  const submit = writeAction((input: number) => {
    const pending = mutation.mutate(input);

    pending.then(
      () => settled.resolve(),
      () => settled.resolve(),
    );

    return pending;
  });

  expect(submit(7, success)).toBeUndefined();
  await settled.promise;
  expect(mutation.getCurrentResult().error).toBe(error);
  expect(success).not.toHaveBeenCalled();
});
