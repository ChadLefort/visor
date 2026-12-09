import { expect, it } from 'bun:test';

import { toProviderResult } from './report';

const ready = (providerId: string, report: Record<string, unknown>) => ({
  status: 'ready',
  providerId,
  source: 'refresh',
  expiresAt: 1,
  report: { providerId, providerName: 'Name', capturedAt: 1, source: 'x', ...report },
});

const window = (minutes: number, used: number, extra: Record<string, unknown> = {}) => ({
  id: `w${minutes}`,
  label: 'Primary limit',
  unit: 'percent',
  used,
  remaining: 100 - used,
  limit: 100,
  windowMinutes: minutes,
  ...extra,
});

it("names Codex's windows by their length and keeps a model's own limits apart", () => {
  const result = toProviderResult(
    'openai-codex',
    ready('openai-codex', {
      buckets: [
        window(300, 25, { groupId: 'codex', groupLabel: 'Codex', resetsAt: 1_900_000_000_000 }),
        window(10_080, 60.04, { groupId: 'codex', groupLabel: 'Codex' }),
        window(10_080, 3, { groupId: 'spark', groupLabel: 'GPT-Codex-Spark' }),
      ],
      metrics: [
        { id: 'credits', label: 'Credits', value: 12, unit: 'count' },
        { id: 'reset-credits', label: 'Usage limit resets', value: 2, unit: 'count' },
      ],
    }),
    'oauth',
  );

  expect(result).toMatchObject({
    id: 'openai-codex',
    name: 'Codex',
    status: 'success',
    banked: { count: 2, expiresLabel: null },
    readings: [{ label: 'Credits', value: 12, unit: 'count' }],
  });
  expect(result?.limits).toEqual([
    {
      label: '5-hour limit',
      kind: 'window',
      windowMinutes: 300,
      percentage: 25,
      resetLabel: expect.stringMatching(/^\d{2}-\d{2} /),
      resetAt: new Date(1_900_000_000_000).toISOString(),
    },
    {
      label: 'Weekly limit',
      kind: 'window',
      windowMinutes: 10_080,
      percentage: 60,
      resetLabel: null,
      resetAt: null,
    },
    {
      label: 'GPT-Codex-Spark Weekly limit',
      kind: 'model',
      model: 'GPT-Codex-Spark',
      windowMinutes: 10_080,
      percentage: 3,
      resetLabel: null,
      resetAt: null,
    },
  ]);
});

it('shares an allowance in money against its limit, and keeps balances and spend as readings', () => {
  const result = toProviderResult(
    'openrouter',
    ready('openrouter', {
      buckets: [
        { id: 'key', label: 'Key limit', unit: 'usd', remaining: 4, limit: 10 },
        { id: 'open', label: 'Spend', unit: 'usd', used: 3 },
      ],
      metrics: [
        { id: 'month', label: 'Usage this month', value: 6, unit: 'usd' },
        { id: 'balance', label: 'Balance', value: 120, unit: 'currency', currency: 'CNY' },
        { id: 'odd', label: 'Odd', value: 1, unit: 'currency', currency: 'yuan' },
        { id: 'pct', label: 'Share', value: 40, unit: 'percent' },
        { id: 'plan', label: 'Plan\u{7}', value: 'Pro\u{200b} plan' },
      ],
    }),
    'key',
  );

  expect(result?.limits).toEqual([
    {
      label: 'Key limit',
      kind: 'credits',
      percentage: 60,
      resetLabel: null,
      resetAt: null,
      amount: { remaining: 4, limit: 10, unit: 'usd' },
    },
    {
      label: 'Spend',
      kind: 'credits',
      percentage: null,
      resetLabel: null,
      resetAt: null,
      amount: { used: 3, unit: 'usd' },
    },
  ]);
  expect(result?.readings).toEqual([
    { label: 'Usage this month', value: 6, unit: 'usd' },
    { label: 'Balance', value: 120, unit: 'currency', currency: 'CNY' },
    { label: 'Odd', value: 1, unit: 'currency' },
    { label: 'Plan', value: 'Pro plan' },
  ]);
});

it('has no account without a credential, and asks to sign in again for one Pi cannot use', () => {
  const missing = { status: 'unavailable', providerId: 'fireworks', reason: 'auth-unavailable' };

  expect(toProviderResult('fireworks', missing, null)).toBeNull();
  expect(
    toProviderResult('openai', { status: 'unavailable', reason: 'unsupported' }, 'key'),
  ).toBeNull();
  expect(toProviderResult('xai', missing, 'oauth', 'sign-in')).toMatchObject({
    status: 'error',
    signInRequired: true,
  });

  const later = toProviderResult('xai', missing, 'oauth', 'transient');

  expect(later).toMatchObject({ status: 'error', errorReason: 'network' });
  expect(later?.signInRequired).toBeUndefined();
  expect(
    toProviderResult('xai', { status: 'unavailable', reason: 'timeout' }, 'oauth'),
  ).toMatchObject({
    errorReason: 'timeout',
  });
  expect(toProviderResult('xai', missing, 'key')).toBeNull();
  expect(toProviderResult('fireworks', missing, 'key')).toMatchObject({
    status: 'error',
    errorMessage: 'Usage unavailable',
  });
  expect(
    toProviderResult('fireworks', { status: 'unavailable', reason: 'selection-required' }, 'key'),
  ).toMatchObject({ status: 'error', errorMessage: 'Pick its billing account in Pi first.' });
});

it("turns malformed answers or another provider's report into an error, never data", () => {
  for (const answer of [
    undefined,
    { status: 'ready' },
    { status: 'unavailable', reason: 'no-service' },
    ready('openai-codex', {
      buckets: [{ label: 'x', unit: 'percent', used: Infinity }],
      metrics: [],
    }),
    ready('openai', { buckets: [], metrics: [] }),
  ]) {
    expect(toProviderResult('openai-codex', answer, 'oauth')).toMatchObject({
      status: 'error',
      limits: [],
    });
  }
});

it("shows an allowance with no limit, like Copilot's unlimited one, as unlimited, named by its login", () => {
  const result = toProviderResult(
    'github-copilot',
    ready('github-copilot', {
      accountLabel: 'octocat',
      buckets: [{ id: 'ai-credits', label: 'AI credits', unit: 'count' }],
      metrics: [],
    }),
    'oauth',
  );

  expect(result).toMatchObject({
    status: 'success',
    limits: [],
    readings: [{ label: 'AI credits', value: 'Unlimited' }],
    accountName: 'octocat',
  });
});
