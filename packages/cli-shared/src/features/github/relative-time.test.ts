import { expect, it } from 'bun:test';

import { relativeTime } from '@visor/cli-shared/features/github/relative-time';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

it.each([
  [-MINUTE, 'just now'],
  [0, 'just now'],
  [30_000, 'just now'],
  [MINUTE, '1m ago'],
  [59 * MINUTE, '59m ago'],
  [HOUR, '1h ago'],
  [23 * HOUR, '23h ago'],
  [DAY, '1d ago'],
  [6 * DAY, '6d ago'],
  [7 * DAY, '1w ago'],
  [28 * DAY, '4w ago'],
  [60 * DAY, '2mo ago'],
  [364 * DAY, '12mo ago'],
  [800 * DAY, '2y ago'],
])('words %d ms ago as %s', (ms, words) => {
  expect(relativeTime(new Date(Date.now() - ms).toISOString())).toBe(words);
});

it('says nothing without a time', () => {
  expect(relativeTime('')).toBe('');
});
