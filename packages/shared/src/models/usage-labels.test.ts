import { expect, it } from 'bun:test';

import { bankedLabel, formatTokens, limitResetText, usageStaleLabel } from './usage-labels';
import fixtures from './usage-labels.fixtures.json';

it('says how many resets are banked', () => {
  expect(bankedLabel({ count: 2 })).toBe('↻ 2 banked resets');
  expect(bankedLabel({ count: 1 })).toBe('↻ 1 banked reset');
});

it('words a reset by the clock here, with midnight and noon as 12', () => {
  const resetText = (local: string) =>
    limitResetText({ kind: 'window', resetAt: new Date(local).toISOString() });

  expect(resetText('2026-10-24T09:47')).toBe('↻ Oct 24, 9:47 AM');
  expect(resetText('2027-01-01T00:00')).toBe('↻ Jan 1, 12:00 AM');
  expect(resetText('2028-02-29T12:05')).toBe('↻ Feb 29, 12:05 PM');
});

it('says when extra usage credits renew instead of an unknown reset', () => {
  const october = new Date(2026, 9, 21);

  expect(limitResetText({ kind: 'extra', resetAt: null }, october)).toBe('↻ Nov 1');
  expect(limitResetText({ kind: 'extra', resetAt: null }, new Date(2026, 11, 5))).toBe('↻ Jan 1');
  expect(limitResetText({ kind: 'window', resetAt: null }, october)).toBeUndefined();
});

it('says how old stale limits are, from when they were read', () => {
  const observed = '2026-10-17T12:00:00.000Z';
  const now = Date.parse(observed);

  for (const [seconds, label] of [
    [-10, 'Couldn’t refresh, showing limits from 1 min ago'],
    [30, 'Couldn’t refresh, showing limits from 1 min ago'],
    [12 * 60 + 59, 'Couldn’t refresh, showing limits from 12 min ago'],
    [3600, 'Couldn’t refresh, showing limits from 1 hr ago'],
    [86_400, 'Couldn’t refresh, showing limits from 1 day ago'],
    [3 * 86_400, 'Couldn’t refresh, showing limits from 3 days ago'],
  ] as const) {
    expect(usageStaleLabel(observed, now + seconds * 1000)).toBe(label);
  }
});

it('claims no age for stale limits whose read time is unknown', () => {
  const now = Date.parse('2026-10-17T12:00:00.000Z');

  for (const value of [null, undefined, '', 'invalid', '2026', '10/17/2026']) {
    expect(usageStaleLabel(value, now)).toBe('Couldn’t refresh, showing older limits');
  }

  expect(usageStaleLabel('2026-10-17T12:00:00.000Z', Number.NaN)).toBe(
    'Couldn’t refresh, showing older limits',
  );
});

it.each(fixtures.tokens)('shortens %p tokens', ({ tokens, label }) => {
  expect(formatTokens(tokens)).toBe(label);
});
