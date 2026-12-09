import { expect, it } from 'bun:test';

import { canRefreshPiForkAttempt } from './attempt';

const request = { requestId: 'stale-attempt', checkpointId: 'old-checkpoint' };

const rejected = (answered: typeof request) =>
  ({ kind: 'rejected', code: 'STALE_CHECKPOINT', ...answered }) as const;

it('offers a fresh fork only after the server rejected this very request', () => {
  expect(canRefreshPiForkAttempt({ request, result: rejected(request) })).toBe(true);
  expect(canRefreshPiForkAttempt({ request })).toBe(false);
  expect(
    canRefreshPiForkAttempt({
      request,
      result: rejected({ ...request, requestId: 'different-request' }),
    }),
  ).toBe(false);
  expect(
    canRefreshPiForkAttempt({
      request,
      result: rejected({ ...request, checkpointId: 'different-checkpoint' }),
    }),
  ).toBe(false);
});
