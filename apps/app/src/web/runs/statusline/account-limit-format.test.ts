import { expect, it } from 'bun:test';

import {
  bankedLabel,
  formatUsageReset,
  limitReset,
  usageUpdatedLabel,
} from './account-limit-format';

it('formats month/day reset labels without inventing a year, timezone or countdown', () => {
  expect(formatUsageReset('10-24 9:47 AM')).toBe('↻ Oct 24, 9:47 AM');
  expect(formatUsageReset('01-01 12:00 AM')).toBe('↻ Jan 1, 12:00 AM');
  expect(formatUsageReset('02-29 1:05 PM')).toBe('↻ Feb 29, 1:05 PM');
});

it('does not guess reset dates from malformed, impossible or missing labels', () => {
  for (const label of [
    null,
    '',
    'Resets Friday',
    '10-24',
    '13-01 1:00 PM',
    '00-01 1:00 PM',
    '04-31 1:00 PM',
    '02-30 1:00 PM',
    '10-00 1:00 PM',
    '10-24 0:00 PM',
    '10-24 13:00 PM',
    '10-24 9:60 AM',
    '10-24 9:47 AM UTC',
  ])
    expect(formatUsageReset(label)).toBe('Reset time unavailable');
});

it('uses one short relative update label from the observation, not cache age', () => {
  const observed = '2026-10-17T12:00:00.000Z';
  const now = Date.parse(observed);

  for (const [seconds, label] of [
    [-10, 'Updated just now'],
    [0, 'Updated just now'],
    [9, 'Updated just now'],
    [39, 'Updated 39s ago'],
    [60, 'Updated 1m ago'],
    [3599, 'Updated 59m ago'],
    [3600, 'Updated 1h ago'],
    [86400, 'Updated 1d ago'],
  ] as const)
    expect(usageUpdatedLabel(observed, now + seconds * 1000)).toBe(label);

  for (const value of [null, '', 'invalid', '2026', '10/17/2026'])
    expect(usageUpdatedLabel(value, now)).toBe('Update time unavailable');

  expect(usageUpdatedLabel(observed, Number.NaN)).toBe('Update time unavailable');
});

it('says when extra usage credits renew instead of an unknown reset', () => {
  const october = new Date(2026, 9, 21);

  expect(limitReset({ label: 'Extra usage', resetLabel: null }, october)).toBe('↻ Nov 1');
  expect(limitReset({ label: 'Extra usage', resetLabel: null }, new Date(2026, 11, 5))).toBe(
    '↻ Jan 1',
  );
  expect(limitReset({ label: 'Weekly limit', resetLabel: null }, october)).toBe(
    'Reset time unavailable',
  );
});

it('banked resets say how many and when the next one expires', () => {
  expect(bankedLabel({ count: 2, expiresLabel: '11-14 3:05 PM' })).toBe(
    '↻ 2 banked resets · expires Nov 14, 3:05 PM',
  );
  expect(bankedLabel({ count: 1, expiresLabel: null })).toBe('↻ 1 banked reset');
  expect(bankedLabel({ count: 1, expiresLabel: 'soon' })).toBe('↻ 1 banked reset');
});
