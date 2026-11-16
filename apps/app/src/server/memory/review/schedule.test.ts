import { expect, test } from 'bun:test';

import { nextReview } from './schedule';

const utc = (iso: string) => Date.parse(iso);

// Monday 16 November 2026.
const MONDAY_NOON = utc('2026-11-16T12:00:00Z');

test('the next review is today’s time while it’s still ahead, otherwise tomorrow’s', () => {
  expect(nextReview(MONDAY_NOON, { time: '15:30', timeZone: 'UTC' })).toBe(
    utc('2026-11-16T15:30:00Z'),
  );
  expect(nextReview(MONDAY_NOON, { time: '03:00', timeZone: 'UTC' })).toBe(
    utc('2026-11-17T03:00:00Z'),
  );
});

test('a review due right now runs next time, not again', () => {
  expect(nextReview(MONDAY_NOON, { time: '12:00', timeZone: 'UTC' })).toBe(
    utc('2026-11-17T12:00:00Z'),
  );
});

test('the time is read in the settings’ zone', () => {
  // 03:00 in Tokyo is 18:00 UTC the day before.
  expect(nextReview(MONDAY_NOON, { time: '03:00', timeZone: 'Asia/Tokyo' })).toBe(
    utc('2026-11-16T18:00:00Z'),
  );
});

test('only the allowed days count, from Sunday', () => {
  // Wednesday and Saturday.
  expect(nextReview(MONDAY_NOON, { time: '03:00', days: [3, 6], timeZone: 'UTC' })).toBe(
    utc('2026-11-18T03:00:00Z'),
  );
  // Only Monday, whose time has passed, waits a week.
  expect(nextReview(MONDAY_NOON, { time: '03:00', days: [1], timeZone: 'UTC' })).toBe(
    utc('2026-11-23T03:00:00Z'),
  );
});

test('no days means no review', () => {
  expect(nextReview(MONDAY_NOON, { time: '03:00', days: [], timeZone: 'UTC' })).toBeUndefined();
});

test('the wall clock holds across a clock change', () => {
  const zone = 'America/New_York';

  // 03:00 is 08:00 UTC in winter and 07:00 UTC once the clocks go forward on 8 March.
  expect(nextReview(utc('2026-03-07T17:00:00Z'), { time: '03:00', timeZone: zone })).toBe(
    utc('2026-03-08T07:00:00Z'),
  );
  // 02:30 doesn't happen on 8 March, so it runs at 03:30.
  expect(nextReview(utc('2026-03-08T05:00:00Z'), { time: '02:30', timeZone: zone })).toBe(
    utc('2026-03-08T07:30:00Z'),
  );
  // 01:30 happens twice on 1 November, and the review runs the first time.
  expect(nextReview(utc('2026-11-01T04:00:00Z'), { time: '01:30', timeZone: zone })).toBe(
    utc('2026-11-01T05:30:00Z'),
  );
});
