import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from 'bun:test';
import type { Mock } from 'bun:test';

import { restoreEnv } from '@visor/cli-shared/env.fixture';

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

const piAnthropic = mock(async (): Promise<{ token: string } | 'sign-in-required' | null> => null);

await mock.module('@visor/cli-shared/features/ai-usage/auth/anthropic', () => ({
  getClaudeKeychainToken: mock(),
  readClaudeCodeFileToken: mock(() => null),
}));

const { mockUsageHost } = await import('@visor/cli-shared/features/ai-usage/pi-usage/host.fixture');

await mockUsageHost(() => ({ anthropicToken: piAnthropic }));

const { mkdtempSync, rmSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');

const { getClaudeKeychainToken, readClaudeCodeFileToken } =
  await import('@visor/cli-shared/features/ai-usage/auth/anthropic');

const { readAnthropicUsageCache, recordAnthropicSuccess } =
  await import('@visor/cli-shared/features/ai-usage/auth/anthropic-cache');

const { fetchConfiguredAnthropicUsage, fetchConfiguredClaudeCodeUsage } =
  await import('@visor/cli-shared/features/ai-usage/providers/anthropic');

const usage = (utilization: number) => ({
  ok: true,
  json: async () => ({ five_hour: { utilization, resets_at: '2026-05-30T00:00:00Z' } }),
});

const rateLimited = {
  ok: false,
  status: 429,
  statusText: 'Too Many Requests',
  headers: { get: () => '0' },
};

const cachedSuccess = {
  id: 'anthropic',
  family: 'anthropic' as const,
  name: 'Anthropic',
  status: 'success' as const,
  limits: [
    {
      label: '5-hour limit',
      kind: 'window' as const,
      percentage: 12,
      resetLabel: null,
      resetAt: null,
    },
  ],
};

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

// oxlint-disable-next-line visor/comments -- which store Claude Code uses follows the platform
// Claude Code's login store follows the platform, so these tests pick theirs.
const usePlatform = () => Object.defineProperty(process, 'platform', { value: 'darwin' });

const restorePlatform = () => {
  if (realPlatform) Object.defineProperty(process, 'platform', realPlatform);
};

describe('anthropic usage caching', () => {
  let mockFetch: ReturnType<typeof mock>;
  let cacheHome: string;
  let now: number;

  beforeEach(() => {
    mock.clearAllMocks();
    usePlatform();
    cacheHome = mkdtempSync(join(tmpdir(), 'anthropic-cache-'));
    process.env['XDG_CACHE_HOME'] = cacheHome;
    now = Date.parse('2026-10-21T12:00:00Z');
    spyOn(Date, 'now').mockImplementation(() => now);
    mockFetch = mock();
    globalThis.fetch = Object.assign(mockFetch, { preconnect: originalFetch.preconnect });
    piAnthropic.mockResolvedValue(null);
    (getClaudeKeychainToken as Mock<typeof getClaudeKeychainToken>).mockResolvedValue({
      accessToken: 'token',
      refreshToken: '',
      expiresAt: Number.MAX_SAFE_INTEGER,
    });
  });

  afterEach(() => {
    rmSync(cacheHome, { recursive: true, force: true });
    restorePlatform();
    restoreEnv(originalEnv);
    globalThis.fetch = originalFetch;
    mock.restore();
  });

  it('reuses a result from another process for a minute', async () => {
    mockFetch.mockResolvedValue(usage(12));

    const first = await fetchConfiguredClaudeCodeUsage();

    now += 30_000;

    const second = await fetchConfiguredClaudeCodeUsage();

    expect(first.status).toBe('success');
    expect(second).toEqual(first);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('shows the last good result when rate limited, then backs off before asking again', async () => {
    recordAnthropicSuccess(cachedSuccess, 'claude-code-usage');
    now += 120_000;
    mockFetch.mockResolvedValue(rateLimited);

    const limited = await fetchConfiguredClaudeCodeUsage();

    expect(limited).toMatchObject({ status: 'success', limits: cachedSuccess.limits });
    expect(limited.detail).toMatch(/^Anthropic rate limited, retrying after /);
    expect(limited.staleObservedAt).toBe(new Date(now - 120_000).toISOString());

    now += 30_000;
    await fetchConfiguredClaudeCodeUsage();
    expect(mockFetch).toHaveBeenCalledTimes(1);

    now += 60_000;
    await fetchConfiguredClaudeCodeUsage();
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(readAnthropicUsageCache('claude-code-usage')).toMatchObject({
      failures: 2,
      blockedUntil: now + 120_000,
    });

    now += 120_000;
    mockFetch.mockResolvedValue(usage(30));

    const recovered = await fetchConfiguredClaudeCodeUsage();

    expect(recovered.limits[0]?.percentage).toBe(30);
    expect(readAnthropicUsageCache('claude-code-usage')).toMatchObject({
      failures: 0,
      blockedUntil: 0,
    });
  });

  it('explains the wait when rate limited with nothing cached', async () => {
    mockFetch.mockResolvedValue(rateLimited);

    const result = await fetchConfiguredClaudeCodeUsage();

    expect(result.status).toBe('error');
    expect(result.errorMessage).toMatch(/^Anthropic rate limited, retrying after /);
  });

  it("keeps Pi's login and Claude Code's apart, reading Claude Code's file when the Keychain has none", async () => {
    mockFetch.mockResolvedValue(usage(12));

    expect(await fetchConfiguredAnthropicUsage()).toMatchObject({
      id: 'anthropic',
      status: 'not-configured',
    });

    (getClaudeKeychainToken as Mock<typeof getClaudeKeychainToken>).mockResolvedValue(null);
    (readClaudeCodeFileToken as Mock<typeof readClaudeCodeFileToken>).mockReturnValue({
      accessToken: 'file-token',
      refreshToken: '',
      expiresAt: 0,
    });

    expect(await fetchConfiguredClaudeCodeUsage()).toMatchObject({
      id: 'anthropic-claude-code',
      name: 'Claude Code',
      status: 'success',
    });
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.anthropic.com/api/oauth/usage',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer file-token' }),
      }),
    );
  });

  it("reads Pi's Anthropic sign-in with the token Pi refreshed", async () => {
    piAnthropic.mockResolvedValue({ token: 'refreshed-token' });
    mockFetch.mockResolvedValue(usage(12));

    const result = await fetchConfiguredAnthropicUsage();

    expect(result).toMatchObject({ id: 'anthropic', status: 'success' });
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.anthropic.com/api/oauth/usage',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer refreshed-token' }),
      }),
    );
  });

  it("asks for a new sign-in when Pi can't refresh its Anthropic one", async () => {
    piAnthropic.mockResolvedValue('sign-in-required');

    const result = await fetchConfiguredAnthropicUsage();

    expect(result).toMatchObject({ status: 'error', signInRequired: true, limits: [] });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
