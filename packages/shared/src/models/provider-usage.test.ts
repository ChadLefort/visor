import { expect, it } from 'bun:test';

import {
  type ProviderUsageAccount,
  type ProviderUsageLimitKind,
  providerUsageSnapshot,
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
