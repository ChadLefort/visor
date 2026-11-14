import { afterEach, beforeEach, describe, expect, it, mock } from 'bun:test';

const originalFetch = globalThis.fetch;

const readJsonFile = mock();

const findCodexAuth = mock();

await mock.module('@visor/cli-shared/features/ai-usage/auth/json', () => ({
  readJsonFile,
}));

const codexLogin = { ...(await import('@visor/cli-shared/features/ai-usage/auth/codex-refresh')) };

await mock.module('@visor/cli-shared/features/ai-usage/auth/codex-refresh', () => ({
  ...codexLogin,
  findCodexAuth,
}));

const { fetchCodexUsage, fetchConfiguredCodexUsage } =
  await import('@visor/cli-shared/features/ai-usage/providers/codex');

describe('fetchConfiguredCodexUsage', () => {
  beforeEach(() => {
    mock.clearAllMocks();
    findCodexAuth.mockReturnValue(null);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it.each(['openai', 'openai-codex'])(
    'reports unsupported usage for direct %s OAuth credentials without a CLI login',
    async (provider) => {
      readJsonFile.mockReturnValue({
        [provider]: {
          type: 'oauth',
          access: 'direct-token',
          scopes: ['openid', 'chatgpt.tokens.use.direct'],
        },
      });

      const fetchMock = mock();

      globalThis.fetch = Object.assign(fetchMock, { preconnect: originalFetch.preconnect });

      const result = await fetchConfiguredCodexUsage();

      expect(result).toMatchObject({
        id: 'codex',
        status: 'error',
        limits: [],
        errorMessage:
          'Usage unavailable: Pi OpenAI direct OAuth does not support the ChatGPT usage API. View usage: https://chatgpt.com/#settings/Usage',
      });
      expect(fetchMock).not.toHaveBeenCalled();
      expect(findCodexAuth).toHaveBeenCalled();
    },
  );

  it.each(['openai', 'openai-codex'])(
    'uses the Codex CLI token for direct %s OAuth',
    async (provider) => {
      findCodexAuth.mockReturnValue('/tmp/codex/auth.json');
      readJsonFile.mockImplementation((path: string) =>
        path === '/tmp/codex/auth.json'
          ? { tokens: { access_token: 'codex-cli-token', account_id: 'cli-account-id' } }
          : {
              [provider]: {
                type: 'oauth',
                access: 'direct-token',
                scopes: ['chatgpt.tokens.use.direct'],
              },
            },
      );

      const fetchMock = mock().mockResolvedValue(
        Response.json({ rate_limit_reset_credits: { available_count: 0 } }),
      );

      globalThis.fetch = Object.assign(fetchMock, { preconnect: originalFetch.preconnect });

      const result = await fetchConfiguredCodexUsage();

      expect(result).toMatchObject({
        id: 'codex',
        name: 'Codex',
        status: 'success',
      });
      expect(fetchMock).toHaveBeenCalledWith('https://chatgpt.com/backend-api/wham/usage', {
        headers: {
          Authorization: 'Bearer codex-cli-token',
          Accept: 'application/json',
          'ChatGPT-Account-Id': 'cli-account-id',
        },
      });
    },
  );

  it.each(['openai', 'openai-codex'])(
    'fetches Codex usage with Pi %s OAuth credentials',
    async (provider) => {
      readJsonFile.mockReturnValue({
        [provider]: { type: 'oauth', access: 'legacy-token', accountId: 'account-id' },
      });

      const fetchMock = mock().mockResolvedValue(
        new Response(JSON.stringify({ rate_limit_reset_credits: { available_count: 0 } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      );

      globalThis.fetch = Object.assign(fetchMock, { preconnect: originalFetch.preconnect });

      const result = await fetchConfiguredCodexUsage();

      expect(result.status).toBe('success');
      expect(fetchMock).toHaveBeenCalledWith('https://chatgpt.com/backend-api/wham/usage', {
        headers: {
          Authorization: 'Bearer legacy-token',
          Accept: 'application/json',
          'ChatGPT-Account-Id': 'account-id',
        },
      });
    },
  );

  it('falls back to the Codex CLI login without a Pi login', async () => {
    findCodexAuth.mockReturnValue('/tmp/codex/auth.json');
    readJsonFile.mockReturnValue({
      tokens: { access_token: 'cli-token', account_id: 'cli-account' },
    });

    const fetchMock = mock().mockResolvedValue(
      Response.json({ rate_limit_reset_credits: { available_count: 0 } }),
    );

    globalThis.fetch = Object.assign(fetchMock, { preconnect: originalFetch.preconnect });

    const result = await fetchConfiguredCodexUsage();

    expect(result).toMatchObject({ id: 'codex', status: 'success' });
    expect(fetchMock).toHaveBeenCalledWith('https://chatgpt.com/backend-api/wham/usage', {
      headers: {
        Authorization: 'Bearer cli-token',
        Accept: 'application/json',
        'ChatGPT-Account-Id': 'cli-account',
      },
    });
  });

  it('preserves HTTP failures for supported Pi OAuth credentials', async () => {
    readJsonFile.mockReturnValue({ openai: { type: 'oauth', access: 'expired-token' } });
    globalThis.fetch = Object.assign(
      mock().mockResolvedValue(new Response(null, { status: 401 })),
      {
        preconnect: originalFetch.preconnect,
      },
    );

    expect(await fetchConfiguredCodexUsage()).toMatchObject({
      status: 'error',
      errorMessage: expect.stringContaining('HTTP 401'),
    });
  });

  it('keeps missing credentials marked as not configured', async () => {
    readJsonFile.mockReturnValue(null);

    const fetchMock = mock();

    globalThis.fetch = Object.assign(fetchMock, { preconnect: originalFetch.preconnect });

    expect(await fetchConfiguredCodexUsage()).toMatchObject({ status: 'not-configured' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('fetchCodexUsage', () => {
  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('retains Codex Spark rate limits for expanded views', async () => {
    const fetchMock = mock().mockResolvedValue(
      new Response(
        JSON.stringify({
          rate_limit: {
            primary_window: { limit_window_seconds: 18_000, used_percent: 10 },
          },
          additional_rate_limits: [
            {
              limit_name: 'GPT-5.3-Codex-Spark',
              rate_limit: {
                primary_window: { limit_window_seconds: 18_000, used_percent: 0 },
                secondary_window: { limit_window_seconds: 604_800, used_percent: 0 },
              },
            },
            {
              limit_name: 'Other model',
              rate_limit: {
                primary_window: { limit_window_seconds: 18_000, used_percent: 25 },
              },
            },
          ],
          rate_limit_reset_credits: { available_count: 0 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    globalThis.fetch = Object.assign(fetchMock, { preconnect: originalFetch.preconnect });

    const result = await fetchCodexUsage('token', 'account');

    expect(result.status).toBe('success');
    expect(result.limits.map((limit) => limit.label)).toEqual([
      '5-hour limit',
      'GPT-5.3-Codex-Spark 5-hour limit',
      'GPT-5.3-Codex-Spark Weekly limit',
      'Other model 5-hour limit',
    ]);
  });
});
