import { expect, it } from 'bun:test';

import { bankedLabel, formatTokens, limitResetText, usageStaleLabel } from './usage-labels';
import fixtures from './usage-labels.fixtures.json';

it('banked resets say how many and when the next one expires', () => {
  expect(bankedLabel({ count: 2, expiresLabel: '11-14 3:05 PM' })).toBe(
    '↻ 2 banked resets · expires Nov 14, 3:05 PM',
  );
  expect(bankedLabel({ count: 1, expiresLabel: null })).toBe('↻ 1 banked reset');
  expect(bankedLabel({ count: 1, expiresLabel: 'soon' })).toBe('↻ 1 banked reset');
});

const resetText = (resetLabel: string | null) => limitResetText({ kind: 'window', resetLabel });

it('reads month/day reset labels without inventing a year, timezone or countdown', () => {
  expect(resetText('10-24 9:47 AM')).toBe('↻ Oct 24, 9:47 AM');
  expect(resetText('01-01 12:00 AM')).toBe('↻ Jan 1, 12:00 AM');
  expect(resetText('02-29 1:05 PM')).toBe('↻ Feb 29, 1:05 PM');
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
  ]) {
    expect(resetText(label)).toBeUndefined();
  }
});

it('says when extra usage credits renew instead of an unknown reset', () => {
  const october = new Date(2026, 9, 21);

  expect(limitResetText({ kind: 'window', resetLabel: '11-07 5:00 AM' }, october)).toBe(
    '↻ Nov 7, 5:00 AM',
  );
  expect(limitResetText({ kind: 'extra', resetLabel: null }, october)).toBe('↻ Nov 1');
  expect(limitResetText({ kind: 'extra', resetLabel: null }, new Date(2026, 11, 5))).toBe(
    '↻ Jan 1',
  );
  expect(limitResetText({ kind: 'window', resetLabel: null }, october)).toBeUndefined();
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
