import { expect, it } from 'bun:test';

import {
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
