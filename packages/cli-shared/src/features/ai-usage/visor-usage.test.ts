import { expect, test } from 'bun:test';

import { providerUsageSnapshot } from '@visor/shared/models/provider-usage';
import type {
  ProviderUsageAccount,
  ProviderUsageFamily,
} from '@visor/shared/models/provider-usage';

import { readVisorUsage } from './visor-usage';

const ON = { anthropic: true, 'claude-code': true };

const account = (label: ProviderUsageAccount['label']): ProviderUsageAccount => ({
  label,
  credentialSource: 'unknown',
  status: 'success',
  observedAt: '2026-11-24T12:00:00.000Z',
  cacheAgeMs: 0,
  stale: false,
  limits: [
    {
      label: 'Weekly limit',
      kind: 'window',
      windowMinutes: 10_080,
      percentage: 40,
      percentageMeaning: 'used',
      resetLabel: '11-30 9:00 AM',
      resetAt: '2026-11-30T15:00:00.000Z',
    },
  ],
});

const snapshot = (family: ProviderUsageFamily, label: ProviderUsageAccount['label']) =>
  providerUsageSnapshot({
    state: 'ready',
    providerId: family,
    family,
    label: 'Provider account limits',
    observedAt: '2026-11-24T12:00:00.000Z',
    cacheAgeMs: 0,
    stale: false,
    account: account(label),
  });

const answering = (snapshots: unknown) => async () => JSON.stringify(snapshots);

test("the running Visor's accounts are the TUI's, Claude Code's under Anthropic", async () => {
  const results = await readVisorUsage(
    ON,
    answering([snapshot('claude-code', 'Claude Code'), snapshot('antigravity', 'Antigravity')]),
  );

  expect(results?.map(({ id, family, name }) => ({ id, family, name }))).toEqual([
    { id: 'anthropic-claude-code', family: 'anthropic', name: 'Claude Code' },
    { id: 'antigravity', family: 'antigravity', name: 'Antigravity' },
  ]);
  expect(results?.[1]?.limits).toEqual([
    {
      label: 'Weekly limit',
      kind: 'window',
      windowMinutes: 10_080,
      percentage: 40,
      resetAt: '11-30 9:00 AM',
      resetTime: Date.parse('2026-11-30T15:00:00.000Z'),
    },
  ]);
});

test('an account switched off in config.json stays off', async () => {
  const results = await readVisorUsage(
    { ...ON, 'claude-code': false },
    answering([snapshot('claude-code', 'Claude Code'), snapshot('openai-codex', 'Codex')]),
  );

  expect(results?.map(({ id }) => id)).toEqual(['openai-codex']);
});

test('without a running Visor, or with an answer that is not its usage, the TUI reads its own', async () => {
  expect(
    await readVisorUsage(ON, async () => {
      throw new Error('Visor backend is not running.');
    }),
  ).toBeUndefined();
  expect(await readVisorUsage(ON, async () => 'Visor backend is not running.')).toBeUndefined();
  expect(await readVisorUsage(ON, answering([{ providerId: 'openai-codex' }]))).toBeUndefined();
});

test('a stale account keeps when its limits were read, and a fresh one carries no time', async () => {
  const stale = providerUsageSnapshot({
    ...snapshot('openai-codex', 'Codex'),
    stale: true,
    account: { ...account('Codex'), stale: true, errorReason: 'network' },
  });

  const [kept, fresh] =
    (await readVisorUsage(ON, answering([stale, snapshot('antigravity', 'Antigravity')]))) ?? [];

  expect(kept?.staleObservedAt).toBe('2026-11-24T12:00:00.000Z');
  expect(fresh).not.toHaveProperty('staleObservedAt');
});

test('an account re-checking right now is not called stale', async () => {
  const checking = providerUsageSnapshot({
    ...snapshot('openai-codex', 'Codex'),
    state: 'loading',
    stale: true,
    account: { ...account('Codex'), stale: true },
  });

  const [result] = (await readVisorUsage(ON, answering([checking]))) ?? [];

  expect(result?.limits).toHaveLength(1);
  expect(result).not.toHaveProperty('staleObservedAt');
});
