import { afterEach, beforeEach, expect, it, mock } from 'bun:test';

import { restoreEnv } from '@visor/cli-shared/env.fixture';

const originalEnv = { ...process.env };

const actualOs = { ...(await import('node:os')) };

await mock.module('node:os', async () => {
  const os = actualOs;

  // The folder each test makes below, never the owner's home.
  return { ...os, homedir: () => home };
});

// Pi's Anthropic sign-in, as Pi hands its token over.
let piToken: { token: string } | null = null;

const fs = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');

const { fetchReadOnlyAnthropicUsage, fetchReadOnlyClaudeCodeUsage } = await import('./anthropic');
const { fakeUsageHost } = await import('../pi-usage/host.fixture');

const host = fakeUsageHost({ anthropicToken: async () => piToken });

let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(join(tmpdir(), 'usage-claude-file-'));
  process.env['HOME'] = home;
  process.env['CLAUDE_CONFIG_DIR'] = '';
  piToken = null;
});

afterEach(() => {
  restoreEnv(originalEnv);
  fs.rmSync(home, { recursive: true, force: true });
});

const write = (path: string, value: unknown) => {
  fs.mkdirSync(join(path, '..'), { recursive: true });
  fs.writeFileSync(path, JSON.stringify(value), { mode: 0o600 });
};

const usage = {
  five_hour: { utilization: 12, resets_at: '2026-10-23T20:00:00Z' },
  seven_day: { utilization: 40, resets_at: '2026-10-27T00:00:00Z' },
};

// Answers with each token's own windows, so the results show which login was read.
const fetch = mock(async (_url: string | URL | Request, init?: RequestInit) => {
  const token = new Headers(init?.headers).get('authorization');

  return Response.json(
    token === 'Bearer claude-token'
      ? usage
      : { extra_usage: { is_enabled: true, utilization: 50 } },
  );
}) as unknown as typeof globalThis.fetch;

const options = () => ({ fetch, host, signal: AbortSignal.timeout(5000) });

it("reads Claude Code's credentials file as its own login, apart from Pi's", async () => {
  piToken = { token: 'pi-token' };
  write(join(home, '.claude/.credentials.json'), {
    claudeAiOauth: {
      accessToken: 'claude-token',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
      scopes: ['user:profile'],
    },
  });

  const labels = (result: Awaited<ReturnType<typeof fetchReadOnlyAnthropicUsage>>) =>
    result?.limits.map((limit) => limit.label);

  expect(labels(await fetchReadOnlyAnthropicUsage(options()))).toEqual(['Extra usage']);
  expect(labels(await fetchReadOnlyClaudeCodeUsage(options()))).toEqual([
    '5-hour limit',
    'Weekly limit',
  ]);
});

it('has nothing to read without a login', async () => {
  expect(await fetchReadOnlyAnthropicUsage(options())).toBeNull();

  if (process.platform !== 'darwin')
    expect(await fetchReadOnlyClaudeCodeUsage(options())).toBeNull();
});

const signIn = () =>
  write(join(home, '.claude/.credentials.json'), {
    claudeAiOauth: {
      accessToken: 'claude-token',
      refreshToken: 'refresh',
      expiresAt: Date.now() + 3_600_000,
      scopes: ['user:profile'],
    },
  });

const answering = (body: unknown) => ({
  fetch: mock(async () => Response.json(body)) as unknown as typeof globalThis.fetch,
  host,
  signal: AbortSignal.timeout(5000),
});

const weeklyAll = {
  kind: 'weekly_all',
  group: 'weekly',
  percent: 40,
  resets_at: '2026-10-27T00:00:00Z',
  scope: null,
};

const scoped = (displayName: string, percent: number, surface: unknown = null) => ({
  kind: 'weekly_scoped',
  group: 'weekly',
  percent,
  resets_at: '2026-10-28T00:00:00Z',
  scope: { model: { id: null, display_name: displayName }, surface },
});

it("shows a model's own weekly window, such as Fable's, right after the weekly one", async () => {
  signIn();

  const result = await fetchReadOnlyClaudeCodeUsage(
    answering({
      ...usage,
      extra_usage: { is_enabled: true, utilization: 5 },
      limits: [weeklyAll, scoped('Fable', 63.25), scoped('Fable', 9, { id: 'chat' })],
    }),
  );

  expect(result?.limits.map(({ label, percentage }) => [label, percentage])).toEqual([
    ['5-hour limit', 12],
    ['Weekly limit', 40],
    ['Fable Weekly limit', 63.3],
    ['Extra usage', 5],
  ]);
  expect(result?.limits[2]?.resetAt).toMatch(/^\d{2}-\d{2} \d{1,2}:\d{2} [AP]M$/);
});

it('adds no model window when the account has none, or only ones it cannot name', async () => {
  signIn();

  const labels = async (body: unknown) =>
    (await fetchReadOnlyClaudeCodeUsage(answering(body)))?.limits.map((limit) => limit.label);

  expect(await labels(usage)).toEqual(['5-hour limit', 'Weekly limit']);
  expect(await labels({ ...usage, limits: [weeklyAll] })).toEqual(['5-hour limit', 'Weekly limit']);
  expect(
    await labels({ ...usage, limits: [scoped('\u001b[31mFable', 5), { kind: 'weekly_scoped' }] }),
  ).toEqual(['5-hour limit', 'Weekly limit']);
});

it("puts extra usage's spend beside its share, in its currency, for Pi's sign-in and Claude Code's", async () => {
  piToken = { token: 'pi-token' };
  signIn();

  const extra = {
    is_enabled: true,
    currency: 'USD',
    decimal_places: 2,
    used_credits: 12000,
    monthly_limit: 50000,
  };

  const body = { five_hour: { utilization: 10 }, extra_usage: { ...extra, utilization: 24 } };

  for (const read of [fetchReadOnlyAnthropicUsage, fetchReadOnlyClaudeCodeUsage])
    expect((await read(answering(body)))?.limits.at(-1)).toMatchObject({
      label: 'Extra usage',
      kind: 'extra',
      percentage: 24,
      amount: { used: 120, remaining: 380, limit: 500, unit: 'currency', currency: 'USD' },
    });

  // Without a share of its own, the spend against the limit gives it.
  const unshared = await fetchReadOnlyAnthropicUsage(answering({ extra_usage: extra }));

  expect(unshared?.limits).toMatchObject([{ kind: 'extra', percentage: 24 }]);

  // An amount Anthropic can't scale is left out rather than guessed.
  const unscaled = await fetchReadOnlyAnthropicUsage(
    answering({ extra_usage: { ...extra, decimal_places: undefined, utilization: 24 } }),
  );

  expect(unscaled?.limits[0]?.amount).toBeUndefined();
});
