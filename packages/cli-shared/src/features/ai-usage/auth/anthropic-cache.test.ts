import { afterEach, beforeEach, describe, expect, it, type Mock, mock, spyOn } from 'bun:test';

import { restoreEnv } from '../../../env.fixture';

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

await mock.module('@visor/cli-shared/utils/shell', () => ({
  runCapture: mock(),
}));
await mock.module('@visor/cli-shared/features/ai-usage/auth/pi-agent', () => ({
  readPiAnthropicCredentials: mock(() => null),
  refreshPiAnthropicCredentials: mock(),
}));
await mock.module('@visor/cli-shared/features/ai-usage/auth/anthropic', () => ({
  getClaudeKeychainToken: mock(),
  readClaudeCodeFileToken: mock(() => null),
  refreshClaudeKeychainToken: mock(),
}));

const { mkdtempSync, rmSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');

const { getClaudeKeychainToken, readClaudeCodeFileToken } =
  await import('@visor/cli-shared/features/ai-usage/auth/anthropic');

const { readAnthropicUsageCache, recordAnthropicSuccess } =
  await import('@visor/cli-shared/features/ai-usage/auth/anthropic-cache');

const { readPiAnthropicCredentials, refreshPiAnthropicCredentials } =
  await import('@visor/cli-shared/features/ai-usage/auth/pi-agent');

const { fetchConfiguredAnthropicUsage, fetchConfiguredClaudeCodeUsage } =
  await import('@visor/cli-shared/features/ai-usage/providers/anthropic');

const { fetchAnthropicUsage } =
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
  limits: [{ label: '5-hour limit', percentage: 12, resetAt: null }],
};

describe('anthropic usage caching', () => {
  let mockFetch: ReturnType<typeof mock>;
  let cacheHome: string;
  let now: number;

  beforeEach(() => {
    mock.clearAllMocks();
    cacheHome = mkdtempSync(join(tmpdir(), 'anthropic-cache-'));
    process.env['XDG_CACHE_HOME'] = cacheHome;
    now = Date.parse('2026-10-21T12:00:00Z');
    spyOn(Date, 'now').mockImplementation(() => now);
    mockFetch = mock();
    globalThis.fetch = Object.assign(mockFetch, { preconnect: originalFetch.preconnect });
    (readPiAnthropicCredentials as Mock<typeof readPiAnthropicCredentials>).mockReturnValue(null);
    (refreshPiAnthropicCredentials as Mock<typeof refreshPiAnthropicCredentials>).mockResolvedValue(
      null,
    );
    (getClaudeKeychainToken as Mock<typeof getClaudeKeychainToken>).mockResolvedValue({
      accessToken: 'token',
      refreshToken: '',
      expiresAt: Number.MAX_SAFE_INTEGER,
    });
  });

  afterEach(() => {
    rmSync(cacheHome, { recursive: true, force: true });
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
    expect(limited.detail).toMatch(/^Cached 2 min ago · Anthropic rate limited, retrying after /);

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

  it("keeps Pi's login and Claude Code's apart, reading Claude Code's file before the Keychain", async () => {
    mockFetch.mockResolvedValue(usage(12));

    expect(await fetchConfiguredAnthropicUsage()).toMatchObject({
      id: 'anthropic',
      status: 'not-configured',
    });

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
    expect(getClaudeKeychainToken).not.toHaveBeenCalled();
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.anthropic.com/api/oauth/usage',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer file-token' }),
      }),
    );
  });

  it('refreshes expired Pi credentials before fetching usage', async () => {
    (readPiAnthropicCredentials as Mock<typeof readPiAnthropicCredentials>).mockReturnValue({
      accessToken: 'expired-token',
      refreshToken: 'refresh-token',
      expiresAt: 0,
    });
    (refreshPiAnthropicCredentials as Mock<typeof refreshPiAnthropicCredentials>).mockResolvedValue(
      {
        accessToken: 'refreshed-token',
        refreshToken: 'next-refresh-token',
        expiresAt: Number.MAX_SAFE_INTEGER,
      },
    );
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        five_hour: { utilization: 12, resets_at: '2026-05-30T00:00:00Z' },
      }),
    });

    const result = await fetchConfiguredAnthropicUsage();

    expect(result.status).toBe('success');
    expect(refreshPiAnthropicCredentials).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      'https://api.anthropic.com/api/oauth/usage',
      expect.objectContaining({
        headers: expect.objectContaining({ Authorization: 'Bearer refreshed-token' }),
      }),
    );
  });

  it('refreshes and retries when Anthropic rejects a Pi access token', async () => {
    (readPiAnthropicCredentials as Mock<typeof readPiAnthropicCredentials>).mockReturnValue({
      accessToken: 'rejected-token',
      refreshToken: 'refresh-token',
      expiresAt: Number.MAX_SAFE_INTEGER,
    });
    (refreshPiAnthropicCredentials as Mock<typeof refreshPiAnthropicCredentials>).mockResolvedValue(
      {
        accessToken: 'refreshed-token',
        refreshToken: 'next-refresh-token',
        expiresAt: Number.MAX_SAFE_INTEGER,
      },
    );
    mockFetch
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          five_hour: { utilization: 12, resets_at: '2026-05-30T00:00:00Z' },
        }),
      });

    const result = await fetchConfiguredAnthropicUsage();

    expect(result.status).toBe('success');
    expect(refreshPiAnthropicCredentials).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

describe('fetchAnthropicUsage', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('labels extra usage only while it is enabled', async () => {
    const respond = (enabled: boolean) =>
      mock().mockResolvedValue({
        ok: true,
        json: async () => ({
          five_hour: null,
          seven_day: { utilization: 4, resets_at: '2026-10-27T12:00:00Z' },
          extra_usage: {
            is_enabled: enabled,
            utilization: 49.44,
            used_credits: 370.81,
            monthly_limit: 750,
          },
        }),
      });

    globalThis.fetch = Object.assign(respond(true), { preconnect: originalFetch.preconnect });
    expect((await fetchAnthropicUsage('token')).limits.map((limit) => limit.label)).toEqual([
      'Weekly limit',
      'Extra usage',
    ]);

    globalThis.fetch = Object.assign(respond(false), { preconnect: originalFetch.preconnect });
    expect((await fetchAnthropicUsage('token')).limits.map((limit) => limit.label)).toEqual([
      'Weekly limit',
    ]);
  });

  it('includes retry guidance for HTTP 429', async () => {
    globalThis.fetch = Object.assign(
      mock().mockResolvedValue({
        ok: false,
        status: 429,
        statusText: 'Too Many Requests',
        headers: { get: () => '30' },
      }),
      { preconnect: originalFetch.preconnect },
    );

    const result = await fetchAnthropicUsage('token');

    expect(result.status).toBe('error');
    expect(result.errorMessage).toContain('Rate limited');
    expect(result.errorMessage).toContain('30');
  });
});
