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

// Pi's usage session, with no sign-ins: pi-usage's providers and Pi's Anthropic one have nothing.
await mock.module('@visor/cli-shared/features/ai-usage/pi-usage/host', () => ({
  usageHost: async () => ({
    anthropicToken: async () => null,
    extraUsage: async () => null,
    run: <T>(read: () => Promise<T>) => read(),
    query: async () => null,
    signedIn: () => [],
  }),
}));
// Whether Claude Code's login can exist on this machine: macOS's Keychain, or its file.
let claudeCodeLogin = true;

await mock.module('@visor/cli-shared/features/ai-usage/auth/anthropic', () => ({
  getClaudeKeychainToken: async () => null,
  readClaudeCodeFileToken: () => null,
  refreshClaudeKeychainToken: async () => null,
  claudeCodeLoginAvailable: () => claudeCodeLogin,
}));

const { getAiUsageProviders } = await import('@visor/cli-shared/features/ai-usage/providers');

const { fetchAnthropicUsage } =
  await import('@visor/cli-shared/features/ai-usage/providers/anthropic');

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
    claudeCodeLogin = true;
  });

  it('skips disabled providers', () => {
    expect(getAiUsageProviders({ anthropic: false, 'claude-code': false }, [])).toEqual([]);
  });

  it("lists Claude Code apart from Pi's Anthropic login, each with its own switch", () => {
    const toggles = { anthropic: false, 'claude-code': false };

    const ids = (enabled: Partial<typeof toggles>) =>
      getAiUsageProviders({ ...toggles, ...enabled }, []).map((provider) => provider.id);

    expect(ids({ anthropic: true })).toEqual(['anthropic']);
    expect(ids({ 'claude-code': true })).toEqual(['anthropic-claude-code']);
  });

  it("leaves Claude Code out where its login can't exist", () => {
    claudeCodeLogin = false;

    expect(
      getAiUsageProviders({ anthropic: true, 'claude-code': true }, []).map(({ id }) => id),
    ).toEqual(['anthropic']);
  });

  it("lists Pi's signed-in providers after visor's own, under their own names", () => {
    expect(
      getAiUsageProviders({ anthropic: true, 'claude-code': false }, [
        'openai-codex',
        'fireworks',
      ]).map(({ id, name }) => [id, name]),
    ).toEqual([
      ['anthropic', 'Anthropic'],
      ['openai-codex', 'Codex'],
      ['fireworks', 'Fireworks'],
    ]);
  });

  it('returns not-configured when no auth found', async () => {
    const { runCapture } = await import('@visor/cli-shared/utils/shell');

    (runCapture as ReturnType<typeof mock>).mockResolvedValue({
      exitCode: 1,
      stdout: '',
      stderr: '',
    });

    const providers = getAiUsageProviders({ anthropic: true, 'claude-code': true }, ['xai']);

    const results = await Promise.all(providers.map((provider) => provider.fetch()));

    expect(results).toHaveLength(3);

    for (const result of results) {
      expect(result.status).toBe('not-configured');
    }

    expect(mockFetch).not.toHaveBeenCalled();
  });
});
