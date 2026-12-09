import { expect, it } from 'bun:test';

import { getNonce, withNonce } from './nonce.server';

it('isolates CSP nonces across concurrent asynchronous renders', async () => {
  expect(getNonce()).toBeUndefined();

  const started = Promise.withResolvers<void>();

  const renders = ['first-request', 'second-request'].map((value) =>
    withNonce(value, async () => {
      await started.promise;

      return getNonce();
    }),
  );

  started.resolve();

  const results = await Promise.all(renders);

  expect(results).toEqual(['first-request', 'second-request']);
  expect(getNonce()).toBeUndefined();
});
