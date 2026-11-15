import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

import { restoreEnv } from '../../env.fixture';

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

const auth = {
  readPiAnthropicCredentials: mock(),
  refreshPiAnthropicCredentials: mock(() => {
    throw new Error('Must never refresh or write Pi auth');
  }),
  getClaudeKeychainToken: mock(),
  readClaudeCodeFileToken: mock(
    (): { accessToken: string; refreshToken: string; expiresAt: number } | null => null,
  ),
  refreshClaudeKeychainToken: mock(() => {
    throw new Error('Must never refresh or write keychain');
  }),
  readPiAuthEntry: mock(),
  findCodexAuth: mock(),
  readCodexLogin: mock(),
  readAnthropicUsageCache: mock(() => {
    throw new Error('Do not reuse identity-less interactive cache');
  }),
  recordAnthropicSuccess: mock(() => {
    throw new Error('Do not write interactive cache');
  }),
  recordAnthropicRateLimit: mock(() => {
    throw new Error('Do not write interactive cache');
  }),
  ghAuthToken: mock((): string => {
    throw new Error('No gh login');
  }),
  // Only gh, for the Copilot billing login.
  runCapture: mock(async (command: string) => {
    if (command !== 'gh') throw new Error('Do not invoke credential helpers');

    try {
      return { exitCode: 0, stdout: auth.ghAuthToken(), stderr: '' };
    } catch {
      return { exitCode: 1, stdout: '', stderr: 'not logged in' };
    }
  }),
};

await mock.module('@visor/cli-shared/features/ai-usage/auth/pi-agent', () => auth);
await mock.module('@visor/cli-shared/features/ai-usage/auth/anthropic', () => auth);

const codexLogin = { ...(await import('@visor/cli-shared/features/ai-usage/auth/codex-refresh')) };

await mock.module('@visor/cli-shared/features/ai-usage/auth/codex-refresh', () => ({
  ...codexLogin,
  findCodexAuth: auth.findCodexAuth,
  readCodexLogin: auth.readCodexLogin,
}));
await mock.module('@visor/cli-shared/utils/shell', () => auth);
await mock.module('@visor/cli-shared/features/ai-usage/auth/anthropic-cache', () => ({
  readAnthropicUsageCache: auth.readAnthropicUsageCache,
  recordAnthropicSuccess: auth.recordAnthropicSuccess,
  recordAnthropicRateLimit: auth.recordAnthropicRateLimit,
  isAnthropicUsageFresh: mock(),
  formatCacheAge: mock(),
}));

const { Readable } = await import('node:stream');

const { createBoundedUsageFetch, queryUsageJson } =
  await import('@visor/cli-shared/features/ai-usage/json');

const { readUsageRequest } = await import('@visor/cli-shared/features/ai-usage/json-cli');

const credentials = { accessToken: 'secret-access', refreshToken: 'secret-refresh', expiresAt: 1 };

// An unexpired Claude Code file login, so reading it doesn't refresh (and lock) the missing file.
const claudeCodeFile = { ...credentials, expiresAt: Date.now() + 3_600_000 };

const signal = () => AbortSignal.timeout(2000);

// A visor that names a Copilot org, as one of your own can.
const copilotOn = {
  openai: true,
  copilot: true,
  anthropic: true,
  'claude-code': true,
  copilot_credits: { org: 'fixture-org', limit: 12_000 },
};

const codexBody = (used: number) => ({
  rate_limit: { primary_window: { used_percent: used, reset_at: 2000000000 } },
  rate_limit_reset_credits: { available_count: 0 },
});

beforeEach(() => {
  mock.clearAllMocks();
  globalThis.fetch = Object.assign(
    mock(() => {
      throw new Error('Unexpected real transport');
    }),
    { preconnect: originalFetch.preconnect },
  );

  for (const read of [
    auth.readPiAnthropicCredentials,
    auth.getClaudeKeychainToken,
    auth.readPiAuthEntry,
    auth.findCodexAuth,
    auth.readCodexLogin,
  ])
    read.mockReturnValue(null);

  auth.readClaudeCodeFileToken.mockReturnValue(null);
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  restoreEnv(originalEnv);
});

describe('read-only usage JSON', () => {
  it.each(['expired', 'missing', 'network-failure', 'unauthorized'] as const)(
    'never refreshes or writes credentials for %s auth',
    async (scenario) => {
      if (scenario !== 'missing') {
        auth.readPiAnthropicCredentials.mockReturnValue(credentials);
        auth.getClaudeKeychainToken.mockResolvedValue(credentials);
      }

      const fetch =
        scenario === 'network-failure'
          ? mock().mockRejectedValue(
              new Error('secret-access /private/auth.json person@example.com'),
            )
          : mock().mockResolvedValue(
              scenario === 'unauthorized'
                ? new Response(null, { status: 401 })
                : Response.json({ five_hour: { utilization: 42 } }),
            );

      const result = await queryUsageJson(
        { protocolVersion: 2, family: 'anthropic' },
        { signal: signal(), fetch },
      );

      expect(auth.refreshPiAnthropicCredentials).not.toHaveBeenCalled();
      expect(auth.refreshClaudeKeychainToken).not.toHaveBeenCalled();
      expect(auth.readPiAuthEntry).not.toHaveBeenCalled();
      expect(auth.ghAuthToken).not.toHaveBeenCalled();
      expect(JSON.stringify(result)).not.toMatch(
        /secret-access|secret-refresh|private|example.com/,
      );

      if (!result.ok) throw new Error('Expected result');

      expect(result.account === null).toBe(scenario === 'missing');
      expect(auth.getClaudeKeychainToken).not.toHaveBeenCalled();
      expect(auth.readAnthropicUsageCache).not.toHaveBeenCalled();
      expect(auth.recordAnthropicSuccess).not.toHaveBeenCalled();
      expect(auth.recordAnthropicRateLimit).not.toHaveBeenCalled();
      expect(auth.runCapture).not.toHaveBeenCalled();

      if (result.account) {
        expect(result.account.cacheAgeMs).toBe(0);
        expect(result.account.stale).toBe(false);
        expect(result.account.status).toBe(
          scenario === 'network-failure' || scenario === 'unauthorized' ? 'error' : 'success',
        );
      }
    },
  );

  it("returns the Codex account's provenance, used percentages and only reset labels", async () => {
    auth.readPiAuthEntry.mockImplementation((id: string) =>
      id === 'openai-codex' ? { type: 'oauth', access: 'pi-secret' } : null,
    );

    const fetch = mock().mockResolvedValue(
      Response.json({
        ...codexBody(23),
        additional_rate_limits: [
          {
            limit_name: 'sk-ant-sensitive-token',
            rate_limit: { primary_window: { used_percent: 3 } },
          },
        ],
      }),
    );

    const result = await queryUsageJson(
      { protocolVersion: 2, family: 'codex' },
      { signal: signal(), fetch },
    );

    if (!result.ok) throw new Error('Expected result');

    expect(result.account).toMatchObject({ label: 'Codex', credentialSource: 'pi-oauth' });
    expect(result.account?.limits[0]).toMatchObject({
      percentage: 23,
      percentageMeaning: 'used',
      resetAt: null,
      resetLabel: expect.any(String),
    });
    expect(result.account?.limits[1]?.label).toBe('Limit 2');
    expect(JSON.stringify(result)).not.toMatch(/secret|sensitive/);
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer pi-secret',
    );
    expect(auth.readPiAnthropicCredentials).not.toHaveBeenCalled();
    expect(auth.ghAuthToken).not.toHaveBeenCalled();
  });

  it('labels a Codex CLI fallback for a direct Pi login honestly', async () => {
    auth.readPiAuthEntry.mockReturnValue({
      type: 'oauth',
      access: 'pi-secret',
      scopes: ['chatgpt.tokens.use.direct'],
    });
    auth.findCodexAuth.mockReturnValue('/fake/codex');
    auth.readCodexLogin.mockReturnValue({
      accessToken: 'cli-secret',
      accountId: 'different-account',
    });

    const fetch = mock().mockResolvedValue(Response.json(codexBody(12)));

    const result = await queryUsageJson(
      { protocolVersion: 2, family: 'codex' },
      { signal: signal(), fetch },
    );

    if (!result.ok) throw new Error('Expected result');

    expect(result.account).toMatchObject({ credentialSource: 'codex-cli', status: 'success' });
    expect(auth.readPiAuthEntry).toHaveBeenCalledWith('openai-codex');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('does not treat API keys as OAuth quotas or invoke gh auth', async () => {
    auth.readPiAuthEntry.mockReturnValue({ type: 'api_key', access: 'not-oauth' });

    const fetch = mock();

    const result = await queryUsageJson(
      { protocolVersion: 2, family: 'codex' },
      { signal: signal(), fetch },
    );

    if (!result.ok) throw new Error('Expected result');

    expect(result.account?.status).toBe('not-configured');
    expect(fetch).not.toHaveBeenCalled();
    expect(auth.ghAuthToken).not.toHaveBeenCalled();
  });

  it('reads Copilot billing with the gh login, never the Pi Copilot token', async () => {
    auth.readPiAuthEntry.mockReturnValue({ type: 'oauth', access: 'pi-copilot-token' });
    auth.ghAuthToken.mockReturnValueOnce('gh-token\n');

    const fetch = mock().mockResolvedValue(
      Response.json({ usageItems: [{ grossQuantity: 3000 }] }),
    );

    const result = await queryUsageJson(
      { protocolVersion: 2, family: 'github-copilot' },
      { signal: signal(), fetch, toggles: copilotOn },
    );

    if (!result.ok) throw new Error('Expected result');

    expect(result.account).toMatchObject({
      label: 'GitHub Copilot',
      status: 'success',
      credentialSource: 'gh-cli',
    });
    expect(result.account?.limits[0]?.percentage).toBe(25);
    expect(auth.ghAuthToken).toHaveBeenCalledTimes(1);
    expect(auth.runCapture).toHaveBeenCalledWith(
      'gh',
      ['auth', 'token', '--hostname', 'github.com'],
      expect.any(Object),
    );
    expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe(
      'Bearer gh-token',
    );
  });

  it('reports Copilot as not configured without a gh login or an org to read', async () => {
    const fetch = mock();

    for (const toggles of [copilotOn, undefined]) {
      const result = await queryUsageJson(
        { protocolVersion: 2, family: 'github-copilot' },
        { signal: signal(), fetch, toggles },
      );

      if (!result.ok) throw new Error('Expected result');

      expect(result.account?.status).toBe('not-configured');
    }

    expect(fetch).not.toHaveBeenCalled();
    expect(auth.ghAuthToken).toHaveBeenCalledTimes(1);
  });

  it('reads each Anthropic login as its own family, and never the other', async () => {
    auth.readPiAnthropicCredentials.mockReturnValue(credentials);
    auth.readClaudeCodeFileToken.mockReturnValue({
      ...claudeCodeFile,
      accessToken: 'claude-token',
    });

    const fetch = mock().mockResolvedValue(Response.json({ five_hour: { utilization: 42 } }));

    const anthropic = await queryUsageJson(
      { protocolVersion: 2, family: 'anthropic' },
      { signal: signal(), fetch },
    );

    const claudeCode = await queryUsageJson(
      { protocolVersion: 2, family: 'claude-code' },
      { signal: signal(), fetch },
    );

    if (!anthropic.ok || !claudeCode.ok) throw new Error('Expected result');

    expect(anthropic.account).toMatchObject({ label: 'Anthropic', credentialSource: 'pi-oauth' });
    expect(claudeCode.account).toMatchObject({
      label: 'Claude Code',
      credentialSource: 'claude-code',
    });
    expect(
      fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get('Authorization')),
    ).toEqual(['Bearer secret-access', 'Bearer claude-token']);
    expect(auth.getClaudeKeychainToken).not.toHaveBeenCalled();
  });

  it("reports Claude Code's Fable window by name, numbers other models', and banks nothing", async () => {
    auth.readClaudeCodeFileToken.mockReturnValue(claudeCodeFile);

    const scoped = (name: string, percent: number) => ({
      kind: 'weekly_scoped',
      percent,
      resets_at: '2026-10-28T00:00:00Z',
      scope: { model: { id: null, display_name: name }, surface: null },
    });

    const fetch = mock().mockResolvedValue(
      Response.json({
        seven_day: { utilization: 40 },
        limits: [scoped('Fable', 63), scoped('Opus', 7)],
      }),
    );

    const result = await queryUsageJson(
      { protocolVersion: 2, family: 'claude-code' },
      { signal: signal(), fetch },
    );

    if (!result.ok) throw new Error('Expected result');

    expect(result.account?.limits.map(({ label, percentage }) => [label, percentage])).toEqual([
      ['Weekly limit', 40],
      ['Fable Weekly limit', 63],
      ['Limit 3', 7],
    ]);
    expect(result.account?.limits[1]?.resetLabel).toEqual(expect.any(String));
    expect(result.account).not.toHaveProperty('banked');
  });

  it("reads Claude Code's Keychain entry on macOS when it has no credentials file, without refreshing", async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');

    Object.defineProperty(process, 'platform', { value: 'darwin' });

    try {
      auth.getClaudeKeychainToken.mockResolvedValue(credentials);

      const fetch = mock().mockResolvedValue(Response.json({ five_hour: { utilization: 42 } }));

      const result = await queryUsageJson(
        { protocolVersion: 2, family: 'claude-code' },
        { signal: signal(), fetch },
      );

      if (!result.ok) throw new Error('Expected result');

      expect(result.account).toMatchObject({ credentialSource: 'claude-code', status: 'success' });
      expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe(
        'Bearer secret-access',
      );
      expect(auth.refreshClaudeKeychainToken).not.toHaveBeenCalled();
    } finally {
      if (platform) Object.defineProperty(process, 'platform', platform);
    }
  });

  it('leaves out what config.json switches off, one switch per Anthropic login', async () => {
    const toggles = {
      openai: true,
      copilot: false,
      anthropic: true,
      'claude-code': false,
    };

    auth.readPiAnthropicCredentials.mockReturnValue(credentials);
    auth.readClaudeCodeFileToken.mockReturnValue(claudeCodeFile);

    const fetch = mock().mockResolvedValue(Response.json({ five_hour: { utilization: 42 } }));

    const anthropic = await queryUsageJson(
      { protocolVersion: 2, family: 'anthropic' },
      { signal: signal(), fetch, toggles },
    );

    if (!anthropic.ok) throw new Error('Expected result');

    expect(anthropic.account?.credentialSource).toBe('pi-oauth');

    const claudeCode = await queryUsageJson(
      { protocolVersion: 2, family: 'claude-code' },
      { signal: signal(), fetch, toggles },
    );

    if (!claudeCode.ok) throw new Error('Expected result');

    expect(claudeCode.account).toBeNull();

    const switchedOn = await queryUsageJson(
      { protocolVersion: 2, family: 'claude-code' },
      { signal: signal(), fetch, toggles: { ...toggles, anthropic: false, 'claude-code': true } },
    );

    if (!switchedOn.ok) throw new Error('Expected result');

    expect(switchedOn.account?.credentialSource).toBe('claude-code');

    const copilot = await queryUsageJson(
      { protocolVersion: 2, family: 'github-copilot' },
      { signal: signal(), fetch, toggles },
    );

    expect(copilot).toEqual({
      protocolVersion: 2,
      ok: true,
      family: 'github-copilot',
      account: null,
    });
    expect(auth.ghAuthToken).not.toHaveBeenCalled();
  });

  it('does not synthesize an Anthropic reset date or a Copilot zero for missing data', async () => {
    auth.readPiAnthropicCredentials.mockReturnValue(credentials);

    const anthropic = await queryUsageJson(
      { protocolVersion: 2, family: 'anthropic' },
      {
        signal: signal(),
        fetch: mock().mockResolvedValue(
          Response.json({ extra_usage: { is_enabled: true, utilization: 12 } }),
        ),
      },
    );

    if (!anthropic.ok) throw new Error('Expected result');

    expect(anthropic.account?.limits[0]).toMatchObject({
      label: 'Extra usage',
      resetLabel: null,
    });
    auth.ghAuthToken.mockReturnValueOnce('fake');

    const copilot = await queryUsageJson(
      { protocolVersion: 2, family: 'github-copilot' },
      {
        signal: signal(),
        fetch: mock().mockResolvedValue(Response.json({})),
        toggles: copilotOn,
      },
    );

    if (!copilot.ok) throw new Error('Expected result');

    expect(copilot.account).toMatchObject({ status: 'error', limits: [] });
  });
});

describe('bounded machine protocol', () => {
  it.each([
    {},
    { protocolVersion: 1, family: 'codex' },
    { protocolVersion: 2, family: 'openai' },
    { protocolVersion: 2, family: 'codex', token: 'secret' },
    { protocolVersion: 2, family: 'codex', accountId: 'a'.repeat(24) },
  ])('rejects malformed or credential-bearing input %j', async (value) => {
    await expect(
      readUsageRequest(Readable.from([JSON.stringify(value)]), signal()),
    ).rejects.toThrow();
  });

  it('accepts exactly one bounded JSON object and rejects multiple or oversized requests', async () => {
    const request = { protocolVersion: 2, family: 'codex' };

    expect(
      await readUsageRequest(Readable.from([JSON.stringify(request)]), signal()),
    ).toEqual<unknown>(request);
    await expect(readUsageRequest(Readable.from(['x'.repeat(4097)]), signal())).rejects.toThrow();
    await expect(readUsageRequest(Readable.from(['{}\n{}']), signal())).rejects.toThrow();

    const controller = new AbortController();
    const input = new Readable({ read() {} });
    const pending = readUsageRequest(input, controller.signal);

    controller.abort();
    await expect(pending).rejects.toThrow();
    expect(input.destroyed).toBe(true);
  });

  it('bounds response bytes, disables redirects and cancels body reads', async () => {
    const fetch = mock().mockResolvedValue(new Response('x'.repeat(1048577)));

    await expect(
      createBoundedUsageFetch(signal(), fetch)('https://fixture.invalid'),
    ).rejects.toThrow('Response limit');
    expect(fetch.mock.calls[0]?.[1]).toMatchObject({
      redirect: 'error',
      signal: expect.any(AbortSignal),
    });

    const controller = new AbortController();
    let cancelled = false;

    const stream = new ReadableStream({
      cancel() {
        cancelled = true;
      },
    });

    const pending = createBoundedUsageFetch(
      controller.signal,
      mock().mockResolvedValue(new Response(stream)),
    )('https://fixture.invalid');

    await Promise.resolve();
    controller.abort();
    await expect(pending).rejects.toThrow();
    expect(cancelled).toBe(true);
  });
});
