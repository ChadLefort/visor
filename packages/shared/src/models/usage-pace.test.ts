import { expect, it } from 'bun:test';

import { limitFullAt } from './usage-pace';

const DAY = 86_400_000;
const now = Date.parse('2026-12-18T12:00:00.000Z');

const weekly = (percentage: number | null, daysLeft: number) => ({
  percentage,
  windowMinutes: 7 * 24 * 60,
  resetAt: new Date(now + daysLeft * DAY).toISOString(),
});

it('says when a limit fills at the pace it has kept since its window opened', () => {
  expect(limitFullAt(weekly(80, 3), now)).toBe(now + DAY);
});

it('says nothing when the pace lasts past the reset', () => {
  expect(limitFullAt(weekly(40, 3), now)).toBeUndefined();
});

it("says nothing when the limit is already full, unused, or its window can't be told", () => {
  expect(limitFullAt(weekly(100, 3), now)).toBeUndefined();
  expect(limitFullAt(weekly(0, 3), now)).toBeUndefined();
  expect(limitFullAt(weekly(null, 3), now)).toBeUndefined();
  expect(limitFullAt({ percentage: 80, resetAt: null }, now)).toBeUndefined();
  expect(limitFullAt({ ...weekly(80, 3), windowMinutes: undefined }, now)).toBeUndefined();
});
