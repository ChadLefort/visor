import { expect, test } from 'bun:test';

import { ProviderUsageAccountSchema } from '@visor/shared/models/provider-usage';

import { quotaAccount } from './quota';

const now = new Date('2026-11-24T12:00:00.000Z');

test("Antigravity's quota groups become windows by their share used, with when each resets", () => {
  const account = quotaAccount(
    {
      at: now.getTime(),
      groups: [
        {
          displayName: 'Gemini Flash',
          buckets: [
            { window: '5h', remainingFraction: 0.75, resetTime: '2026-11-24T15:00:00.000Z' },
            { window: 'weekly', remainingFraction: 0.4, resetTime: '2026-11-30T09:30:00.000Z' },
          ],
        },
        { displayName: 'Gemini Pro', buckets: [{ window: '5h', remainingFraction: 1 }] },
      ],
    },
    now,
  );

  expect(ProviderUsageAccountSchema.safeParse(account).success).toBe(true);
  expect(account).toMatchObject({ label: 'Antigravity', status: 'success', stale: false });
  expect(account.limits).toEqual([
    {
      label: 'Gemini Flash 5-hour limit',
      kind: 'window',
      covers: ['gemini', 'flash'],
      windowMinutes: 300,
      percentage: 25,
      percentageMeaning: 'used',
      resetLabel: expect.stringMatching(/^\d{2}-\d{2} \d{1,2}:\d{2} [AP]M$/),
      resetAt: '2026-11-24T15:00:00.000Z',
    },
    {
      label: 'Gemini Flash Weekly limit',
      kind: 'window',
      covers: ['gemini', 'flash'],
      windowMinutes: 10_080,
      percentage: 60,
      percentageMeaning: 'used',
      resetLabel: expect.any(String),
      resetAt: '2026-11-30T09:30:00.000Z',
    },
    {
      label: 'Gemini Pro 5-hour limit',
      kind: 'window',
      covers: ['gemini', 'pro'],
      windowMinutes: 300,
      percentage: 0,
      percentageMeaning: 'used',
      resetLabel: null,
      resetAt: null,
    },
  ]);
});

test('a window it has no length for keeps its name, and readings that make no sense are left out', () => {
  const account = quotaAccount(
    {
      at: now.getTime(),
      groups: [
        {
          displayName: 'Gemini Flash',
          buckets: [
            { window: 'Monthly', remainingFraction: 0.5, resetTime: 'not a date' },
            { window: 'weekly', remainingFraction: Number.NaN },
            { window: '5h', remainingFraction: 1.5 },
          ],
        },
      ],
    },
    now,
  );

  expect(
    account.limits.map(({ label, windowMinutes, percentage, resetAt }) => [
      label,
      windowMinutes,
      percentage,
      resetAt,
    ]),
  ).toEqual([
    ['Gemini Flash Monthly', undefined, 50, null],
    ['Gemini Flash 5-hour limit', 300, 0, null],
  ]);
  expect(ProviderUsageAccountSchema.safeParse(account).success).toBe(true);
});

test("the groups as Antigravity names them lose the word models, which every limit's name implies", () => {
  const account = quotaAccount(
    {
      at: now.getTime(),
      groups: [
        { displayName: 'Gemini Models', buckets: [{ window: 'weekly', remainingFraction: 1 }] },
        { displayName: 'Claude and GPT models', buckets: [{ window: '5h', remainingFraction: 1 }] },
      ],
    },
    now,
  );

  expect(account.limits.map(({ label, covers }) => [label, covers])).toEqual([
    ['Gemini Weekly limit', ['gemini']],
    ['Claude and GPT 5-hour limit', ['claude', 'gpt']],
  ]);
});
