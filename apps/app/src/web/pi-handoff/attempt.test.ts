import { expect, it } from 'bun:test';

import { canRefreshPiForkAttempt, nextFork } from './attempt';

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

it('retries a failed fork as it was, forks once, and forks again only once the conversation moved on', () => {
  const failed = { requestId: 'one', checkpointId: 'c1' };
  const base = { idle: false, outdated: false, requestId: 'one', latest: 'c2' };

  expect(nextFork({ ...base, failed })).toBe(failed);
  expect(nextFork({ ...base, idle: true })).toEqual({ requestId: 'one', checkpointId: 'c2' });
  expect(nextFork(base)).toBeUndefined();
  expect(nextFork({ ...base, outdated: true })).toMatchObject({ checkpointId: 'c2' });
  expect(nextFork({ ...base, outdated: true })?.requestId).not.toBe('one');
  expect(nextFork({ ...base, idle: true, latest: undefined })).toBeUndefined();
});
