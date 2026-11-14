import { expect, it } from 'bun:test';

import { getNonce, withNonce } from './nonce.server';

it('isolates CSP nonces across concurrent asynchronous renders', async () => {
  expect(getNonce()).toBeUndefined();

  const results = await Promise.all(
    ['first-request', 'second-request'].map((value) =>
      withNonce(value, async () => {
        await Bun.sleep(1);

        return getNonce();
      }),
    ),
  );

  expect(results).toEqual(['first-request', 'second-request']);
  expect(getNonce()).toBeUndefined();
});
