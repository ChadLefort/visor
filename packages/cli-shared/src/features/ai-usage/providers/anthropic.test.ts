import { afterEach, beforeEach, expect, it, mock } from 'bun:test';

import { restoreEnv } from '../../../env.fixture';

const originalEnv = { ...process.env };

const actualOs = { ...(await import('node:os')) };

await mock.module('node:os', async () => {
  const os = actualOs;

  // The folder each test makes below, never the owner's home.
  return { ...os, homedir: () => home };
});

const fs = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');

const { fetchReadOnlyAnthropicUsage, fetchReadOnlyClaudeCodeUsage } = await import('./anthropic');

let home: string;

beforeEach(() => {
  home = fs.mkdtempSync(join(tmpdir(), 'usage-claude-file-'));
  process.env['HOME'] = home;
  process.env['CLAUDE_CONFIG_DIR'] = '';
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

const options = () => ({ fetch, signal: AbortSignal.timeout(5000) });

it("reads Claude Code's credentials file as its own login, apart from Pi's", async () => {
  write(join(home, '.pi/agent/auth.json'), { anthropic: { type: 'oauth', access: 'pi-token' } });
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
