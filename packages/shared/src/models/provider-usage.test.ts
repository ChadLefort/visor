import { expect, it } from 'bun:test';

import {
  limitToWatch,
  mostUsedFirst,
  type ProviderUsageAccount,
  type ProviderUsageLimitKind,
  providerUsageSnapshot,
  usageWindowKind,
} from './provider-usage';

const limit = (
  label: string,
  percentage: number | null,
  kind: ProviderUsageLimitKind = 'window',
) => ({
  label,
  kind,
  percentage,
  percentageMeaning: 'used' as const,
  resetLabel: null,
  resetAt: null,
});

const snapshot = (limits: ProviderUsageAccount['limits']) =>
  providerUsageSnapshot({
    state: 'ready',
    providerId: 'claude-code',
    family: 'claude-code',
    label: 'Provider account limits',
    account: {
      label: 'Claude Code',
      credentialSource: 'claude-code',
      status: 'success',
      observedAt: '2026-11-22T12:00:00.000Z',
      cacheAgeMs: 0,
      stale: false,
      limits,
    },
    observedAt: '2026-11-22T12:00:00.000Z',
    cacheAgeMs: 0,
    stale: false,
  });

it("shows the first three windows with a share, leaving a model's own for the details", () => {
  const { meters, primary } = snapshot([
    limit('5-hour limit', 12),
    limit('Fable Weekly limit', 95, 'model'),
    limit('Weekly limit', 40),
    limit('Monthly limit', null),
    limit('Extra usage', 30, 'extra'),
    limit('30-day limit', 80),
  ]);

  expect(meters.map(({ label }) => label)).toEqual(['5-hour limit', 'Weekly limit', 'Extra usage']);
  expect(primary?.label).toBe('Weekly limit');
});

it('has no meters or ring for an account that reported none', () => {
  expect(snapshot([limit('Weekly limit', null)])).toMatchObject({ meters: [], primary: null });
});

it('lists limits most used first, those without a share last', () => {
  expect(
    [limit('A', 10), limit('B', null), limit('C', 70)]
      .toSorted(mostUsedFirst)
      .map(({ label }) => label),
  ).toEqual(['C', 'A', 'B']);
});

it("marks a window by its length, whatever it's called", () => {
  expect(usageWindowKind({ kind: 'window', windowMinutes: 300 })).toBe('clock');
  expect(usageWindowKind({ kind: 'window', windowMinutes: 1440 })).toBe('calendar');
  expect(usageWindowKind({ kind: 'credits', windowMinutes: 43_200 })).toBe('calendar');
  expect(usageWindowKind({ kind: 'window' })).toBe('gauge');
  expect(usageWindowKind({ kind: 'extra' })).toBe('credits');
});

it('carries a window length from its limit to its meter', () => {
  const { meters } = snapshot([{ ...limit('5-hour limit', 12), windowMinutes: 300 }]);

  expect(meters[0]?.windowMinutes).toBe(300);
});

it('words a reset once, for every client to show as it is', () => {
  const { account } = snapshot([
    { ...limit('Weekly limit', 40), resetLabel: '11-07 5:00 AM' },
    limit('5-hour limit', 10),
  ]);

  expect(account?.limits.map(({ resetText }) => resetText)).toEqual([
    '↻ Nov 7, 5:00 AM',
    undefined,
  ]);
});

it('words each amount once, for every client to show as it is', () => {
  const read = snapshot([
    {
      ...limit('Extra usage', 60, 'extra'),
      amount: { used: 6, limit: 10, unit: 'usd' },
    },
    { ...limit('Credits', null, 'credits'), amount: { remaining: 1200, unit: 'count' } },
    { ...limit('Monthly', null, 'credits'), amount: { unit: 'usd' } },
  ]);

  expect(read.account?.limits.map(({ amountLabel }) => amountLabel)).toEqual([
    '$6.00 of $10.00 used',
    '1,200 left',
    undefined,
  ]);
});

it('words a reading in its own unit, or as the provider wrote it', () => {
  const read = providerUsageSnapshot({
    ...snapshot([]),
    account: {
      label: 'Claude Code',
      credentialSource: 'claude-code',
      status: 'success',
      observedAt: '2026-11-22T12:00:00.000Z',
      cacheAgeMs: 0,
      stale: false,
      limits: [],
      readings: [
        { label: 'Balance', value: 12.5, unit: 'usd' },
        { label: 'Spend', value: 3, unit: 'currency', currency: 'EUR' },
        { label: 'Plan', value: 'Pro' },
      ],
    },
  });

  expect(read.account?.readings?.map(({ valueLabel }) => valueLabel)).toEqual([
    '$12.50',
    '3 EUR',
    'Pro',
  ]);
});

const account = (name: string, limits: ProviderUsageAccount['limits']) => ({ name, limits });

it("watches the fullest account's ring limit, not a model's own or a window past the ring's", () => {
  const watched = limitToWatch(
    [
      account('a', [
        limit('5-hour limit', 10),
        limit('Fable Weekly limit', 99, 'model'),
        limit('Weekly limit', 20),
        limit('Monthly limit', 30),
        limit('30-day limit', 98),
      ]),
      account('b', [limit('Weekly limit', 40)]),
      account('c', [limit('Weekly limit', null)]),
    ],
    ({ limits }) => limits,
  );

  expect(watched?.account.name).toBe('b');
  expect(watched?.limit.percentage).toBe(40);
});

it('watches extra usage on an account billed by it, though a plan window is fuller', () => {
  const watched = limitToWatch(
    [
      account('billed', [
        limit('Weekly limit', 90),
        { ...limit('Extra usage', 30, 'extra'), amount: { used: 3, limit: 10, unit: 'usd' } },
      ]),
      account('plan', [limit('Weekly limit', 50)]),
    ],
    ({ limits }) => limits,
  );

  expect(watched?.account.name).toBe('plan');
  expect(limitToWatch([account('none', [])], ({ limits }) => limits)).toBeUndefined();
});
