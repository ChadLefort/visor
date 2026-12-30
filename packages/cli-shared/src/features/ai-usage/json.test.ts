import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

import { restoreEnv } from '@visor/cli-shared/env.fixture';
import { BoundedBodyError } from '@visor/shared/bounded-body';
import { PROVIDER_USAGE_PROTOCOL_VERSION } from '@visor/shared/models/provider-usage';
import type { PiUsageFamily } from '@visor/shared/models/provider-usage';

import type { UsageHost } from './pi-usage/host';
import { mockUsageHost } from './pi-usage/host.fixture';

const originalEnv = { ...process.env };
const originalFetch = globalThis.fetch;

const auth = {
  getClaudeKeychainToken: mock(),
  readClaudeCodeFileToken: mock(
    (): { accessToken: string; refreshToken: string; expiresAt: number } | null => null,
  ),
  readAnthropicUsageCache: mock(() => {
    throw new Error('Do not reuse identity-less interactive cache');
  }),
  recordAnthropicSuccess: mock(() => {
    throw new Error('Do not write interactive cache');
  }),
  recordAnthropicRateLimit: mock(() => {
    throw new Error('Do not write interactive cache');
  }),
  runCapture: mock(async () => {
    throw new Error('Do not invoke credential helpers');
  }),
};

let answers: Partial<UsageHost> = {};

await mockUsageHost(() => answers);

await mock.module('@visor/cli-shared/features/ai-usage/auth/anthropic', () => auth);
await mock.module('@visor/cli-shared/process/shell', () => auth);
await mock.module('@visor/cli-shared/features/ai-usage/auth/anthropic-cache', () => ({
  readAnthropicUsageCache: auth.readAnthropicUsageCache,
  recordAnthropicSuccess: auth.recordAnthropicSuccess,
  recordAnthropicRateLimit: auth.recordAnthropicRateLimit,
  isAnthropicUsageFresh: mock(),
}));

const { Readable } = await import('node:stream');

const { createBoundedUsageFetch, queryUsageJson } =
  await import('@visor/cli-shared/features/ai-usage/json');

const { readUsageRequest } = await import('@visor/cli-shared/features/ai-usage/json-request');

const credentials = { accessToken: 'secret-access', refreshToken: 'secret-refresh', expiresAt: 1 };

const claudeCodeFile = { ...credentials, expiresAt: Date.now() + 3_600_000 };

const signal = () => AbortSignal.timeout(2000);

const request = (family: 'anthropic' | 'claude-code' | PiUsageFamily) =>
  ({ protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, family }) as const;

beforeEach(() => {
  mock.clearAllMocks();
  globalThis.fetch = Object.assign(
    mock(() => {
      throw new Error('Unexpected real transport');
    }),
    { preconnect: originalFetch.preconnect },
  );

  auth.getClaudeKeychainToken.mockReturnValue(null);
  auth.readClaudeCodeFileToken.mockReturnValue(null);
  answers = {};
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  restoreEnv(originalEnv);
});

describe('read-only usage JSON', () => {
  it.each(['signed-in', 'missing', 'network-failure', 'unauthorized'] as const)(
    "reads Pi's Anthropic sign-in through Pi for %s auth, without leaking it",
    async (scenario) => {
      answers = {
        anthropicToken: async () => (scenario === 'missing' ? null : { token: 'secret-access' }),
        query: async () => {
          throw new Error('Anthropic never goes through pi-usage');
        },
      };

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

      const result = await queryUsageJson(request('anthropic'), { signal: signal(), fetch });

      expect(JSON.stringify(result)).not.toMatch(
        /secret-access|secret-refresh|private|example.com/,
      );

      if (!result.ok) throw new Error('Expected result');

      expect(result.account === null).toBe(scenario === 'missing');
      expect(auth.getClaudeKeychainToken).not.toHaveBeenCalled();
      expect(auth.readAnthropicUsageCache).not.toHaveBeenCalled();
      expect(auth.recordAnthropicSuccess).not.toHaveBeenCalled();
      expect(auth.runCapture).not.toHaveBeenCalled();

      if (result.account) {
        expect(result.account.cacheAgeMs).toBe(0);
        expect(result.account.stale).toBe(false);
        expect(result.account.status).toBe(scenario === 'signed-in' ? 'success' : 'error');
      }
    },
  );

  it("asks for a new sign-in when Pi can't refresh its Anthropic one", async () => {
    answers.anthropicToken = async () => 'sign-in-required';

    const fetch = mock();
    const result = await queryUsageJson(request('anthropic'), { signal: signal(), fetch });

    if (!result.ok) throw new Error('Expected result');

    expect(result.account).toMatchObject({
      label: 'Anthropic',
      status: 'error',
      errorCode: 'SIGN_IN_REQUIRED',
      limits: [],
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("returns a pi-usage provider's limits, amounts and readings as Pi's", async () => {
    answers.query = async (family) =>
      family !== 'openrouter'
        ? null
        : {
            id: 'openrouter',
            family: 'openrouter',
            name: 'OpenRouter',
            status: 'success',
            limits: [
              {
                label: 'Key limit',
                kind: 'credits',
                percentage: 60,
                resetLabel: null,
                resetAt: null,
                amount: { used: 6, remaining: 4, limit: 10, unit: 'usd' },
              },
              {
                label: '5-hour limit',
                kind: 'window',
                percentage: 25,
                resetLabel: '01-02 3:00 PM',
                resetAt: new Date(1_900_000_000_000).toISOString(),
              },
            ],
            readings: [{ label: 'Usage this month', value: 6, unit: 'usd' }],
          };

    const result = await queryUsageJson(request('openrouter'), {
      signal: signal(),
      fetch: mock(),
    });

    if (!result.ok) throw new Error('Expected result');

    expect(result).toMatchObject({
      protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
      family: 'openrouter',
    });
    expect(result.account).toMatchObject({
      label: 'OpenRouter',
      credentialSource: 'pi',
      status: 'success',
      readings: [{ label: 'Usage this month', value: 6, unit: 'usd' }],
    });
    expect(result.account?.limits).toEqual([
      {
        label: 'Key limit',
        kind: 'credits',
        percentage: 60,
        percentageMeaning: 'used',
        resetLabel: null,
        resetAt: null,
        amount: { used: 6, remaining: 4, limit: 10, unit: 'usd' },
      },
      {
        label: '5-hour limit',
        kind: 'window',
        percentage: 25,
        percentageMeaning: 'used',
        resetLabel: '01-02 3:00 PM',
        resetAt: new Date(1_900_000_000_000).toISOString(),
      },
    ]);
  });

  it('reports no account for a provider pi-usage has nothing for, and a sign-in to renew', async () => {
    const none = await queryUsageJson(request('fireworks'), { signal: signal() });

    if (!none.ok) throw new Error('Expected result');

    expect(none.account).toBeNull();

    answers.query = async () => ({
      id: 'openai-codex',
      family: 'openai-codex',
      name: 'Codex',
      status: 'error',
      limits: [],
      errorMessage: 'Sign in again',
      signInRequired: true,
    });

    const expired = await queryUsageJson(request('openai-codex'), { signal: signal() });

    if (!expired.ok) throw new Error('Expected result');

    expect(expired.account).toMatchObject({
      label: 'Codex',
      status: 'error',
      errorCode: 'SIGN_IN_REQUIRED',
    });
  });

  it('banks Codex rate limit resets from pi-usage', async () => {
    answers.query = async () => ({
      id: 'openai-codex',
      family: 'openai-codex',
      name: 'Codex',
      status: 'success',
      limits: [
        { label: 'Weekly limit', kind: 'window', percentage: 10, resetLabel: null, resetAt: null },
      ],
      banked: { count: 2, expiresLabel: null },
    });

    const result = await queryUsageJson(request('openai-codex'), { signal: signal() });

    if (!result.ok) throw new Error('Expected result');

    expect(result.account?.banked).toEqual({ count: 2, expiresLabel: null });
  });

  it("puts extra usage's spend beside the plan windows", async () => {
    answers.anthropicToken = async () => ({ token: 'secret-access' });

    const fetch = mock().mockResolvedValue(
      Response.json({
        five_hour: { utilization: 42 },
        extra_usage: {
          is_enabled: true,
          currency: 'USD',
          decimal_places: 2,
          used_credits: 12_000,
          monthly_limit: 50_000,
        },
      }),
    );

    const result = await queryUsageJson(request('anthropic'), { signal: signal(), fetch });

    if (!result.ok) throw new Error('Expected result');

    expect(result.account?.limits).toEqual([
      expect.objectContaining({ label: '5-hour limit', percentage: 42 }),
      expect.objectContaining({
        label: 'Extra usage',
        kind: 'extra',
        percentage: 24,
        amount: { used: 120, remaining: 380, limit: 500, unit: 'currency', currency: 'USD' },
      }),
    ]);
  });

  it('names the work account by its profile, and keeps a transient failure apart from a sign-in', async () => {
    answers.anthropicToken = async () => ({ token: 'secret-access' });

    const fetch = mock(async (url: string | URL | Request) =>
      (typeof url === 'string' ? url : url instanceof URL ? url.href : url.url).endsWith('/profile')
        ? Response.json({ account: { email: 'work@example.com' } })
        : new Response(null, { status: 503, statusText: 'Unavailable' }),
    );

    const failed = await queryUsageJson(request('anthropic'), { signal: signal(), fetch });

    if (!failed.ok) throw new Error('Expected result');

    expect(failed.account).toMatchObject({
      status: 'error',
      errorCode: 'USAGE_UNAVAILABLE',
      errorReason: 'provider-error',
      accountName: 'work@example.com',
    });

    answers.anthropicToken = async () => 'unreachable';

    const unreachable = await queryUsageJson(request('anthropic'), {
      signal: signal(),
      fetch,
    });

    if (!unreachable.ok) throw new Error('Expected result');

    expect(unreachable.account).toMatchObject({
      errorCode: 'USAGE_UNAVAILABLE',
      errorReason: 'network',
    });
  });

  it('reads each Anthropic login as its own family, and never the other', async () => {
    answers.anthropicToken = async () => ({ token: 'secret-access' });
    auth.readClaudeCodeFileToken.mockReturnValue({
      ...claudeCodeFile,
      accessToken: 'claude-token',
    });

    const fetch = mock().mockResolvedValue(Response.json({ five_hour: { utilization: 42 } }));

    const anthropic = await queryUsageJson(request('anthropic'), { signal: signal(), fetch });

    const claudeCode = await queryUsageJson(request('claude-code'), {
      signal: signal(),
      fetch,
    });

    if (!anthropic.ok || !claudeCode.ok) throw new Error('Expected result');

    expect(anthropic.account).toMatchObject({ label: 'Anthropic', credentialSource: 'pi-oauth' });
    expect(claudeCode.account).toMatchObject({
      label: 'Claude Code',
      credentialSource: 'claude-code',
    });
    expect(
      fetch.mock.calls
        .filter(([url]) => String(url).endsWith('/api/oauth/usage'))
        .map(([, init]) => new Headers(init?.headers).get('Authorization')),
    ).toEqual(['Bearer secret-access', 'Bearer claude-token']);
  });
  it("reports Claude Code's model windows by their model's name, and banks nothing", async () => {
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

    const result = await queryUsageJson(request('claude-code'), { signal: signal(), fetch });

    if (!result.ok) throw new Error('Expected result');

    expect(
      result.account?.limits.map(({ label, kind, percentage }) => [label, kind, percentage]),
    ).toEqual([
      ['Weekly limit', 'window', 40],
      ['Fable Weekly limit', 'model', 63],
      ['Opus Weekly limit', 'model', 7],
    ]);
    expect(result.account?.limits[1]?.model).toBe('Fable');
    expect(result.account?.limits[1]?.resetLabel).toEqual(expect.any(String));
    expect(result.account).not.toHaveProperty('banked');
  });

  it("on macOS, reads Claude Code's Keychain entry before any credentials file", async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');

    Object.defineProperty(process, 'platform', { value: 'darwin' });

    try {
      auth.readClaudeCodeFileToken.mockReturnValue({
        ...claudeCodeFile,
        accessToken: 'file-access',
      });
      auth.getClaudeKeychainToken.mockResolvedValue(credentials);

      const fetch = mock().mockResolvedValue(Response.json({ five_hour: { utilization: 42 } }));

      const result = await queryUsageJson(request('claude-code'), { signal: signal(), fetch });

      if (!result.ok) throw new Error('Expected result');

      expect(result.account).toMatchObject({ credentialSource: 'claude-code', status: 'success' });
      expect(
        fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get('Authorization')),
      ).toEqual(['Bearer secret-access']);
    } finally {
      if (platform) Object.defineProperty(process, 'platform', platform);
    }
  });

  it("reads Claude Code's Keychain entry on macOS when it has no credentials file", async () => {
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');

    Object.defineProperty(process, 'platform', { value: 'darwin' });

    try {
      auth.getClaudeKeychainToken.mockResolvedValue(credentials);

      const fetch = mock().mockResolvedValue(Response.json({ five_hour: { utilization: 42 } }));

      const result = await queryUsageJson(request('claude-code'), {
        signal: signal(),
        fetch,
      });

      if (!result.ok) throw new Error('Expected result');

      expect(result.account).toMatchObject({ credentialSource: 'claude-code', status: 'success' });
      expect(new Headers(fetch.mock.calls[0]?.[1]?.headers).get('Authorization')).toBe(
        'Bearer secret-access',
      );
    } finally {
      if (platform) Object.defineProperty(process, 'platform', platform);
    }
  });

  it('leaves out what config.json switches off, one switch per Anthropic login', async () => {
    const toggles = { anthropic: true, 'claude-code': false };

    answers.anthropicToken = async () => ({ token: 'secret-access' });
    auth.readClaudeCodeFileToken.mockReturnValue(claudeCodeFile);

    const fetch = mock().mockResolvedValue(Response.json({ five_hour: { utilization: 42 } }));

    const anthropic = await queryUsageJson(request('anthropic'), {
      signal: signal(),
      fetch,
      toggles,
    });

    if (!anthropic.ok) throw new Error('Expected result');

    expect(anthropic.account?.credentialSource).toBe('pi-oauth');

    const claudeCode = await queryUsageJson(request('claude-code'), {
      signal: signal(),
      fetch,
      toggles,
    });

    expect(claudeCode).toEqual({
      protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
      ok: true,
      family: 'claude-code',
      account: null,
    });

    const switchedOn = await queryUsageJson(request('claude-code'), {
      signal: signal(),
      fetch,
      toggles: { anthropic: false, 'claude-code': true },
    });

    if (!switchedOn.ok) throw new Error('Expected result');

    expect(switchedOn.account?.credentialSource).toBe('claude-code');
  });

  it('does not synthesize an Anthropic reset date for missing data', async () => {
    answers.anthropicToken = async () => ({ token: 'secret-access' });

    const anthropic = await queryUsageJson(request('anthropic'), {
      signal: signal(),
      fetch: mock().mockResolvedValue(
        Response.json({ extra_usage: { is_enabled: true, utilization: 12 } }),
      ),
    });

    if (!anthropic.ok) throw new Error('Expected result');

    expect(anthropic.account?.limits[0]).toMatchObject({
      label: 'Extra usage',
      resetLabel: null,
      resetAt: null,
    });
  });
});

describe('bounded machine protocol', () => {
  it.each([
    {},
    { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION - 1, family: 'anthropic' },
    { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, family: 'codex' },
    { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, family: 'openai-codex', token: 'secret' },
    {
      protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION,
      family: 'openai-codex',
      accountId: 'a'.repeat(24),
    },
  ])('rejects malformed or credential-bearing input %j', async (value) => {
    await expect(
      readUsageRequest(Readable.from([JSON.stringify(value)]), signal()),
    ).rejects.toThrow();
  });

  it('accepts exactly one bounded JSON object and rejects multiple or oversized requests', async () => {
    const body = { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, family: 'openai-codex' };

    expect(
      await readUsageRequest(Readable.from([JSON.stringify(body)]), signal()),
    ).toEqual<unknown>(body);
    await expect(readUsageRequest(Readable.from(['x'.repeat(4097)]), signal())).rejects.toThrow();
    await expect(readUsageRequest(Readable.from(['{}\n{}']), signal())).rejects.toThrow();

    const controller = new AbortController();
    const input = new Readable({ read() {} });
    const pending = readUsageRequest(input, controller.signal);

    controller.abort();
    await expect(pending).rejects.toThrow();
    expect(input.destroyed).toBe(true);
  });

  it('rejects an already aborted query before reading any sign-in', async () => {
    const query = mock(async () => null);
    const anthropicToken = mock(async () => null);

    answers = { query, anthropicToken };

    for (const family of ['openai-codex', 'anthropic'] as const) {
      await expect(
        queryUsageJson(request(family), { signal: AbortSignal.abort() }),
      ).rejects.toMatchObject({ name: 'AbortError' });
    }

    expect(query).not.toHaveBeenCalled();
    expect(anthropicToken).not.toHaveBeenCalled();
  });

  it('bounds response bytes, disables redirects and cancels body reads', async () => {
    const fetch = mock().mockResolvedValue(new Response('x'.repeat(1_048_577)));

    globalThis.fetch = Object.assign(fetch, { preconnect: originalFetch.preconnect });

    await expect(createBoundedUsageFetch(signal())('https://fixture.invalid')).rejects.toThrow(
      BoundedBodyError,
    );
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

    globalThis.fetch = Object.assign(mock().mockResolvedValue(new Response(stream)), {
      preconnect: originalFetch.preconnect,
    });

    const pending = createBoundedUsageFetch(controller.signal)('https://fixture.invalid');

    await Promise.resolve();
    controller.abort();
    await expect(pending).rejects.toThrow();
    expect(cancelled).toBe(true);
  });
});
