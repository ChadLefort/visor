import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

import { restoreEnv } from '../../env.fixture';

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;
const actualFs = { ...(await import('node:fs')) };

await mock.module('@visor/cli-shared/utils/shell', () => ({
  runCapture: mock(),
}));
await mock.module('node:child_process', () => ({
  execFileSync: mock(() => {
    throw new Error('gh not configured');
  }),
}));
// Credential readers must not consult the owner's filesystem.
await mock.module('node:fs', async () => {
  const actual = actualFs;

  return {
    ...actual,
    existsSync: mock(() => false),
    readFileSync: mock(() => ''),
  };
});

const { mkdtempSync, rmSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const { join } = await import('node:path');

await mock.module('@visor/cli-shared/features/ai-usage/auth/pi-agent', () => ({
  readPiAuthEntry: () => null,
  readPiAnthropicCredentials: () => null,
  refreshPiAnthropicCredentials: async () => null,
}));
await mock.module('@visor/cli-shared/features/ai-usage/auth/anthropic', () => ({
  getClaudeKeychainToken: async () => null,
  readClaudeCodeFileToken: () => null,
  refreshClaudeKeychainToken: async () => null,
  claudeCodeLoginAvailable: () => process.platform === 'darwin',
}));

const { formatResetDate, getUsageColor } =
  await import('@visor/cli-shared/features/ai-usage/formatting');

const { getAiUsageProviders } = await import('@visor/cli-shared/features/ai-usage/providers');

const { fetchAnthropicUsage } =
  await import('@visor/cli-shared/features/ai-usage/providers/anthropic');

const { fetchCodexUsage } = await import('@visor/cli-shared/features/ai-usage/providers/codex');

const { fetchCopilotUsage } = await import('@visor/cli-shared/features/ai-usage/providers/copilot');

const hex = (await import('@visor/cli-shared/theme/colors')).currentColors();

describe('getUsageColor', () => {
  it('returns muted hex for null', () => {
    expect(getUsageColor(hex, null)).toBe(hex.muted);
  });

  it('returns success hex for 0', () => {
    expect(getUsageColor(hex, 0)).toBe(hex.success);
  });

  it('returns success hex for 49', () => {
    expect(getUsageColor(hex, 49)).toBe(hex.success);
  });

  it('returns warn hex for 50', () => {
    expect(getUsageColor(hex, 50)).toBe(hex.warn);
  });

  it('returns warn hex for 79', () => {
    expect(getUsageColor(hex, 79)).toBe(hex.warn);
  });

  it('returns error hex for 80', () => {
    expect(getUsageColor(hex, 80)).toBe(hex.error);
  });

  it('returns error hex for 100', () => {
    expect(getUsageColor(hex, 100)).toBe(hex.error);
  });
});

describe('formatResetDate', () => {
  it('returns null for null', () => {
    expect(formatResetDate(null)).toBeNull();
  });

  it('returns null for string "null"', () => {
    expect(formatResetDate('null')).toBeNull();
  });

  it('returns null for "N/A"', () => {
    expect(formatResetDate('N/A')).toBeNull();
  });

  it('returns null for empty string', () => {
    expect(formatResetDate('')).toBeNull();
  });

  it('formats unix timestamp in seconds', () => {
    // 2024-01-01 00:00:00 UTC = 1704067200
    const result = formatResetDate(1704067200);

    expect(result).not.toBeNull();
    expect(result).toMatch(/^\d{2}-\d{2} \d{1,2}:\d{2} (AM|PM)$/);
  });

  it('formats unix timestamp in milliseconds', () => {
    const result = formatResetDate(1704067200000);

    expect(result).not.toBeNull();
    expect(result).toMatch(/^\d{2}-\d{2} \d{1,2}:\d{2} (AM|PM)$/);
  });

  it('formats ISO string', () => {
    const result = formatResetDate('2024-06-15T14:30:00Z');

    expect(result).not.toBeNull();
    expect(result).toMatch(/^\d{2}-\d{2} \d{1,2}:\d{2} (AM|PM)$/);
  });

  it('formats midnight as 12:xx AM', () => {
    // Use a date at midnight local time
    const midnight = new Date();

    midnight.setHours(0, 15, 0, 0);

    const result = formatResetDate(midnight.toISOString());

    expect(result).toContain('12:15 AM');
  });

  it('formats noon as 12:xx PM', () => {
    const noon = new Date();

    noon.setHours(12, 30, 0, 0);

    const result = formatResetDate(noon.toISOString());

    expect(result).toContain('12:30 PM');
  });

  it('returns null for invalid date string', () => {
    expect(formatResetDate('not-a-date')).toBeNull();
  });
});

describe('provider HTTP error handling', () => {
  let mockFetch: ReturnType<typeof mock>;

  beforeEach(() => {
    mockFetch = mock();
    globalThis.fetch = Object.assign(mockFetch, { preconnect: originalFetch.preconnect });
  });

  afterEach(() => {
    mock.restore();
    globalThis.fetch = originalFetch;
  });

  it('codex returns error on !res.ok', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 401, statusText: 'Unauthorized' });

    const result = await fetchCodexUsage('token', 'account');

    expect(result.status).toBe('error');
    expect(result.errorMessage).toContain('401');
  });

  it('codex parses primary, secondary, and additional windows', async () => {
    mockFetch.mockResolvedValue({
      ok: true,
      json: async () => ({
        rate_limit: {
          secondary_window: {
            used_percent: 72.3,
            reset_at: 1704067200,
            limit_window_seconds: 604800,
          },
          primary_window: {
            used_percent: 18.4,
            reset_at: 1704056400,
            limit_window_seconds: 10800,
          },
        },
        additional_rate_limits: [
          {
            limit_name: 'Code Review',
            rate_limit: {
              primary_window: {
                used_percent: 40,
                reset_at: 1704056400,
                limit_window_seconds: 10800,
              },
            },
          },
        ],
      }),
    });

    const result = await fetchCodexUsage('token', 'account');

    expect(result.status).toBe('success');
    expect(result.limits.map((limit) => limit.label)).toEqual([
      '3-hour limit',
      'Weekly limit',
      'Code Review 3-hour limit',
    ]);
  });

  it('copilot returns error on !res.ok', async () => {
    mockFetch.mockResolvedValue({ ok: false, status: 401, statusText: 'Unauthorized' });

    const result = await fetchCopilotUsage('token', { org: 'fixture-org', limit: 12_000 });

    expect(result.status).toBe('error');
    expect(result.errorMessage).toContain('401');
  });

  it('anthropic returns error on !res.ok', async () => {
    mockFetch.mockResolvedValue({
      ok: false,
      status: 401,
      statusText: 'Unauthorized',
      headers: { get: () => null },
    });

    const result = await fetchAnthropicUsage('token');

    expect(result.status).toBe('error');
    expect(result.errorMessage).toContain('expired or invalid');
  });
});

describe('getAiUsageProviders', () => {
  let mockFetch: ReturnType<typeof mock>;
  let cache = '';

  beforeEach(() => {
    mockFetch = mock();
    globalThis.fetch = Object.assign(mockFetch, { preconnect: originalFetch.preconnect });
    // The Anthropic loader keeps its last result on disk; keep the real one out of this test.
    cache = mkdtempSync(join(tmpdir(), 'ai-usage-cache-'));
    process.env['XDG_CACHE_HOME'] = cache;
  });

  afterEach(() => {
    mock.restore();
    globalThis.fetch = originalFetch;
    restoreEnv(originalEnv);
    rmSync(cache, { recursive: true, force: true });
  });

  it('skips disabled providers', () => {
    expect(
      getAiUsageProviders({
        openai: false,
        copilot: false,
        anthropic: false,
        'claude-code': false,
      }),
    ).toEqual([]);
  });

  it("lists Claude Code apart from Pi's Anthropic login, each with its own switch", () => {
    const toggles = {
      openai: false,
      copilot: false,
      anthropic: false,
      'claude-code': false,
    };

    const ids = (enabled: Partial<typeof toggles>) =>
      getAiUsageProviders({ ...toggles, ...enabled }).map((provider) => provider.id);

    expect(ids({ anthropic: true })).toEqual(['anthropic']);

    if (process.platform === 'darwin')
      expect(ids({ 'claude-code': true })).toEqual(['anthropic-claude-code']);
  });

  it('returns not-configured when no auth found', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');

    (runCapture as ReturnType<typeof mock>).mockResolvedValue({
      exitCode: 1,
      stdout: '',
      stderr: '',
    });

    const providers = getAiUsageProviders({
      openai: true,
      copilot: true,
      anthropic: true,
      'claude-code': true,
    });

    const results = await Promise.all(providers.map((provider) => provider.fetch()));

    // Claude Code gets its own entry where its login can exist: the macOS Keychain, or its file.
    expect(results).toHaveLength(process.platform === 'darwin' ? 4 : 3);

    for (const result of results) {
      expect(result.status).toBe('not-configured');
    }

    expect(mockFetch).not.toHaveBeenCalled();
  });
});
