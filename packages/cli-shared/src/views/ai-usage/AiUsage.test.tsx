import { afterEach, expect, test } from 'bun:test';

import { openShell } from '@visor/cli-shared/app/shell-driver.fixture';
import { sharedViews } from '@visor/cli-shared/app/views';
import type { CliConfig } from '@visor/cli-shared/cli/config';
import { usageFixture } from '@visor/cli-shared/features/ai-usage/client.fixture';
import type { ProviderResult, UsageLimit } from '@visor/cli-shared/features/ai-usage/types';

const definition = { sections: [], views: sharedViews };

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

const limit = (label: string, percentage: number, changes: Partial<UsageLimit> = {}) => ({
  label,
  kind: 'window' as const,
  percentage,
  resetLabel: '11-07 3:00 PM',
  resetAt: null,
  ...changes,
});

const claude: ProviderResult = {
  id: 'anthropic',
  family: 'anthropic',
  name: 'Claude Code',
  accountName: 'Aperture',
  status: 'success',
  limits: [limit('Weekly limit', 62), limit('5-hour limit', 34)],
};

const codex: ProviderResult = {
  id: 'openai-codex',
  family: 'openai-codex',
  name: 'Codex',
  status: 'success',
  limits: [
    limit('5-hour limit', 18),
    limit('Spark limit', 3, { kind: 'model', model: 'GPT-6-Codex-Spark' }),
  ],
};

const openUsage = async (read: () => ProviderResult[], config?: Partial<CliConfig>) => {
  const page = await openShell({
    definition,
    config,
    initialView: { name: 'ai-usage' },
    usage: usageFixture(read),
  });

  cleanups.push(page.leave);

  return page;
};

test('shows the fullest limit first, then each provider with room between its bars', async () => {
  const page = await openUsage(() => [codex, claude]);

  await page.sees('Aperture');
  await page.sees('62%');

  const rows = (await page.frame()).split('\n');
  const heading = rows.findIndex((row) => row.includes('Aperture'));
  const [first = '', gap, second, ...after] = rows.slice(heading + 2);

  expect(rows.find((row) => row.includes('Limit to watch'))).toContain('Claude Code · Weekly');
  expect(first).toContain('Weekly');
  expect(first).toContain('Nov 7, 3:00 PM');
  expect(gap?.trim()).toBe('');
  expect(second).toContain('5-hour');
  expect(after.slice(0, 2).map((row) => row.trim())).toEqual(['', '']);
  expect(after[2]).toContain('Codex');
});

test('offers only what the page can do, and m shows the limits it hides', async () => {
  const page = await openUsage(() => [codex]);

  await page.sees('Show more');

  const frame = await page.frame();

  expect(frame).not.toContain('Move');
  expect(frame).not.toContain('Open');
  expect(frame).not.toContain('Spark');
  await page.press('m');
  await page.sees('Spark');
  await page.press('m');
  await page.gone('Spark');
});

test('r reads the limits again', async () => {
  let used = 18;

  const page = await openUsage(() => [{ ...codex, limits: [limit('Weekly limit', used)] }]);

  await page.sees('18%');
  used = 47;
  await page.press('r');
  await page.sees('47%');
});

test('says when a provider needs a new sign-in or cannot be read', async () => {
  const trouble = { status: 'error' as const, limits: [] };

  const page = await openUsage(() => [
    { ...claude, ...trouble, signInRequired: true },
    { ...codex, ...trouble, errorReason: 'network', errorMessage: 'The network is down.' },
  ]);

  await page.sees("Sign in again to read this account's usage.");
  await page.sees('Usage unavailable for now: The network is down.');
});

test('says when no provider is signed in, as on a new install that lists none', async () => {
  const page = await openUsage(() => [{ ...claude, status: 'not-configured', limits: [] }]);

  await page.sees('No provider is signed in.');

  const fresh = await openUsage(() => []);

  await fresh.sees('No provider is signed in.');
});

test('says when config.json switches every provider off', async () => {
  const page = await openUsage(() => [], { ai_usage: { anthropic: false, 'claude-code': false } });

  await page.sees('Every provider is switched off in config.json.');
});
