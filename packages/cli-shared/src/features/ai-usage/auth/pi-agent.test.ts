import { afterEach, beforeEach, describe, expect, it, type Mock, mock, spyOn } from 'bun:test';

const originalFetch = globalThis.fetch;

const readJsonFile = mock();

const writeJsonFile = mock();

await mock.module('@visor/cli-shared/features/ai-usage/auth/json', () => ({ readJsonFile }));
await mock.module('@visor/cli-shared/utils/json-file', () => ({
  withJsonFileLock: mock(
    (_path: string, callback: (throwIfCompromised: () => void) => Promise<unknown>) =>
      callback(() => undefined),
  ),
  writeJsonFile,
}));

const { readPiAnthropicCredentials, refreshPiAnthropicCredentials } =
  await import('@visor/cli-shared/features/ai-usage/auth/pi-agent');

const storedAuth = {
  anthropic: {
    type: 'oauth',
    access: 'access-token',
    refresh: 'refresh-token',
    expires: 123,
  },
  codex: {
    type: 'oauth',
    access: 'codex-token',
  },
};

describe('Pi Anthropic credentials', () => {
  beforeEach(() => {
    mock.clearAllMocks();
    readJsonFile.mockReturnValue(structuredClone(storedAuth));
    writeJsonFile.mockReturnValue(true);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    mock.restore();
  });

  it('reads the complete OAuth credential', () => {
    expect(readPiAnthropicCredentials()).toEqual({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresAt: 123,
    });
  });

  it('refreshes and persists rotated credentials', async () => {
    spyOn(Date, 'now').mockReturnValue(1_000_000);
    globalThis.fetch = Object.assign(
      mock().mockResolvedValue({
        ok: true,
        json: async () => ({
          access_token: 'next-access-token',
          refresh_token: 'next-refresh-token',
          expires_in: 3600,
        }),
      }),
      { preconnect: originalFetch.preconnect },
    );

    const refreshed = await refreshPiAnthropicCredentials({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresAt: 123,
    });

    expect(refreshed).toEqual({
      accessToken: 'next-access-token',
      refreshToken: 'next-refresh-token',
      expiresAt: 4_300_000,
    });
    expect(fetch).toHaveBeenCalledWith(
      'https://platform.claude.com/v1/oauth/token',
      expect.objectContaining({
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
      }),
    );
    expect(
      JSON.parse((fetch as unknown as Mock<typeof fetch>).mock.calls[0]?.[1]?.body as string),
    ).toEqual({
      grant_type: 'refresh_token',
      client_id: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
      refresh_token: 'refresh-token',
    });
    expect(writeJsonFile).toHaveBeenCalledWith(expect.stringContaining('/.pi/agent/auth.json'), {
      ...storedAuth,
      anthropic: {
        type: 'oauth',
        access: 'next-access-token',
        refresh: 'next-refresh-token',
        expires: 4_300_000,
      },
    });
  });

  it('retries transient token endpoint failures', async () => {
    const mockFetch = mock()
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ 'retry-after': '0.001' }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          access_token: 'next-access-token',
          refresh_token: 'next-refresh-token',
          expires_in: 3600,
        }),
      });

    globalThis.fetch = Object.assign(mockFetch, { preconnect: originalFetch.preconnect });

    const refresh = refreshPiAnthropicCredentials({
      accessToken: 'access-token',
      refreshToken: 'refresh-token',
      expiresAt: 123,
    });

    expect(await refresh).toMatchObject({ accessToken: 'next-access-token' });
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});
