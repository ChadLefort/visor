import { expect, test } from 'bun:test';

import { ProviderUsageAccountSchema } from '@visor/shared/models/provider-usage';

import { AGY_USAGE } from './agy-usage.fixture';
import { AgyUsageSchema, quotaAccount } from './quota';

const now = new Date('2026-12-02T12:00:00.000Z');

const groups = () => {
  const usage = AgyUsageSchema.parse(AGY_USAGE);

  if (!usage.command) throw new Error('The fixture has no usage.');

  return usage.command.data.groups;
};

test("agy's usage groups become windows by their share used, leaving out ones that don't apply", () => {
  const account = quotaAccount(groups(), now);

  expect(ProviderUsageAccountSchema.safeParse(account).success).toBe(true);
  expect(account).toMatchObject({ label: 'Antigravity', status: 'success', stale: false });
  expect(account.limits).toEqual([
    {
      label: 'Gemini Weekly limit',
      kind: 'window',
      covers: ['gemini'],
      windowMinutes: 10_080,
      percentage: 1,
      percentageMeaning: 'used',
      resetLabel: expect.any(String),
      resetAt: '2026-12-08T17:45:14.000Z',
    },
    {
      label: 'Gemini 5-hour limit',
      kind: 'window',
      covers: ['gemini'],
      windowMinutes: 300,
      percentage: 0,
      percentageMeaning: 'used',
      resetLabel: null,
      resetAt: null,
    },
    {
      label: 'Claude and GPT Weekly limit',
      kind: 'window',
      covers: ['claude', 'gpt'],
      windowMinutes: 10_080,
      percentage: 100,
      percentageMeaning: 'used',
      resetLabel: expect.any(String),
      resetAt: '2026-12-03T05:46:19.000Z',
    },
  ]);
});

test('a window it has no length for keeps its name, and readings that make no sense are left out', () => {
  const account = quotaAccount(
    [
      {
        name: 'Gemini Flash',
        buckets: [
          { window: 'Monthly', remaining_fraction: 0.5, reset_time: 'not a date' },
          { window: '5h', remaining_fraction: 1.5 },
        ],
      },
    ],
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
});
