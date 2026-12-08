import { expect, test } from 'bun:test';

import { nextReview } from './schedule';

const utc = (iso: string) => Date.parse(iso);

const MONDAY_NOON = utc('2026-11-16T12:00:00Z');

test('settings without days review every day', () => {
  expect(nextReview(MONDAY_NOON, { time: '15:30', timeZone: 'UTC' })).toBe(
    utc('2026-11-16T15:30:00Z'),
  );
  expect(nextReview(MONDAY_NOON, { time: '03:00', timeZone: 'UTC' })).toBe(
    utc('2026-11-17T03:00:00Z'),
  );
});

test('only the chosen days count, and no days means no review', () => {
  expect(nextReview(MONDAY_NOON, { time: '03:00', days: [3, 6], timeZone: 'UTC' })).toBe(
    utc('2026-11-18T03:00:00Z'),
  );
  expect(nextReview(MONDAY_NOON, { time: '03:00', days: [], timeZone: 'UTC' })).toBeUndefined();
});
