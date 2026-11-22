import { expect, it } from 'bun:test';

import { limitReset, usageUpdatedLabel } from './account-limit-format';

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

  expect(limitReset({ kind: 'extra', resetLabel: null }, october)).toBe('↻ Nov 1');
  expect(limitReset({ kind: 'extra', resetLabel: null }, new Date(2026, 11, 5))).toBe('↻ Jan 1');
  expect(limitReset({ kind: 'window', resetLabel: null }, october)).toBe('Reset time unavailable');
});
