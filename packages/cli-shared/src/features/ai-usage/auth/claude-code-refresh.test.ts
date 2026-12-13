import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'bun:test';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { queryUsageJson } from '@visor/cli-shared/features/ai-usage/json';
import { fetchReadOnlyClaudeCodeUsage } from '@visor/cli-shared/features/ai-usage/providers/anthropic';
import type { UsageFetch } from '@visor/cli-shared/features/ai-usage/request';
import { PROVIDER_USAGE_PROTOCOL_VERSION } from '@visor/shared/models/provider-usage';

const originalConfigDir = process.env.CLAUDE_CONFIG_DIR;

const realPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

// oxlint-disable-next-line visor/comments -- which store Claude Code uses follows the platform
// On Linux Claude Code's login is the credentials file these tests refresh.
const usePlatform = () => Object.defineProperty(process, 'platform', { value: 'linux' });

const restorePlatform = () => {
  if (realPlatform) Object.defineProperty(process, 'platform', realPlatform);
};

// oxlint-disable-next-line visor/comments
// Deleted after every test, so never worked out from the home: without the test preload, that is
// the owner's real ~/.claude.
const claudeHome = mkdtempSync(join(tmpdir(), 'visor-claude-code-'));
const credentialsPath = join(claudeHome, '.credentials.json');
const usageUrl = 'https://api.anthropic.com/api/oauth/usage';

const writeCredentials = (accessToken: string, expiresAt: number) => {
  mkdirSync(claudeHome, { recursive: true });
  writeFileSync(
    credentialsPath,
    JSON.stringify({
      claudeAiOauth: {
        accessToken,
        refreshToken: 'old-refresh',
        expiresAt,
        scopes: ['user:inference', 'user:profile'],
        subscriptionType: 'max',
        rateLimitTier: 'fixture-tier',
      },
      mcpOAuth: { kept: true },
    }),
    { mode: 0o600 },
  );
};

const readCredentials = () => JSON.parse(readFileSync(credentialsPath, 'utf8'));

type TokenReply = { status: number; body: unknown };

let tokenReply: TokenReply;
let tokenRequests: { contentType: string | null; body: unknown }[];

const tokenServer = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  fetch: async (request) => {
    tokenRequests.push({
      contentType: request.headers.get('content-type'),
      body: await request.json(),
    });

    return Response.json(tokenReply.body, { status: tokenReply.status });
  },
});

const claudeCodeTokenUrl = new URL('/v1/oauth/token', tokenServer.url).href;

const usageFetch =
  (acceptedToken: string, onUnauthorized?: () => void): UsageFetch =>
  async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    if (url === 'https://platform.claude.com/v1/oauth/token') {
      return fetch(claudeCodeTokenUrl, init);
    }

    if (url !== usageUrl) throw new Error(`Unexpected ${url}`);

    if (new Headers(init?.headers).get('Authorization') === `Bearer ${acceptedToken}`) {
      return Response.json({ five_hour: { utilization: 13 }, seven_day: { utilization: 2 } });
    }

    onUnauthorized?.();

    return new Response(null, { status: 401 });
  };

const read = (acceptedToken: string, onUnauthorized?: () => void) =>
  fetchReadOnlyClaudeCodeUsage({
    signal: AbortSignal.timeout(5000),
    fetch: usageFetch(acceptedToken, onUnauthorized),
  });

const refreshBody = {
  grant_type: 'refresh_token',
  refresh_token: 'old-refresh',
  client_id: '9d1c250a-e61b-44d9-88ed-5944d1962f5e',
};

describe("Claude Code's file login refresh", () => {
  beforeAll(() => {
    // Claude Code's real login would otherwise be found through an inherited config directory.
    process.env.CLAUDE_CONFIG_DIR = claudeHome;
    usePlatform();
  });

  beforeEach(() => {
    tokenRequests = [];
    tokenReply = {
      status: 200,
      body: { access_token: 'next-access', refresh_token: 'next-refresh', expires_in: 28_800 },
    };
  });

  afterEach(() => {
    rmSync(claudeHome, { recursive: true, force: true });
  });

  afterAll(() => {
    restorePlatform();

    if (originalConfigDir === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = originalConfigDir;

    void tokenServer.stop(true);
  });

  it('refreshes an expiring login first and writes the tokens back in its own shape', async () => {
    writeCredentials('old-access', Date.now() - 60_000);

    const before = Date.now();
    const result = await read('next-access');

    expect(result).toMatchObject({
      status: 'success',
      limits: [{ percentage: 13 }, { percentage: 2 }],
    });
    expect(tokenRequests).toEqual([{ contentType: 'application/json', body: refreshBody }]);

    const saved = readCredentials();

    expect(saved).toEqual({
      claudeAiOauth: {
        accessToken: 'next-access',
        refreshToken: 'next-refresh',
        expiresAt: expect.any(Number),
        scopes: ['user:inference', 'user:profile'],
        subscriptionType: 'max',
        rateLimitTier: 'fixture-tier',
      },
      mcpOAuth: { kept: true },
    });
    expect(Number.isInteger(saved.claudeAiOauth.expiresAt)).toBe(true);
    expect(saved.claudeAiOauth.expiresAt - before).toBeGreaterThanOrEqual(28_800_000);
    expect(saved.claudeAiOauth.expiresAt - Date.now()).toBeLessThanOrEqual(28_800_000);
    expect(statSync(credentialsPath).mode & 0o777).toBe(0o600);
    expect(readdirSync(claudeHome)).toEqual(['.credentials.json']);
  });

  it('refreshes after a 401 and keeps the refresh token when none comes back', async () => {
    writeCredentials('old-access', Date.now() + 3_600_000);
    tokenReply.body = { access_token: 'next-access', expires_in: 28_800 };

    const result = await read('next-access');

    expect(result?.status).toBe('success');
    expect(tokenRequests).toHaveLength(1);
    expect(readCredentials().claudeAiOauth).toMatchObject({
      accessToken: 'next-access',
      refreshToken: 'old-refresh',
    });
  });

  it('uses the login Claude Code already refreshed instead of spending the old refresh token', async () => {
    writeCredentials('old-access', Date.now() + 3_600_000);

    const result = await read('next-access', () =>
      writeCredentials('next-access', Date.now() + 3_600_000),
    );

    expect(result?.status).toBe('success');
    expect(tokenRequests).toEqual([]);
  });

  it('reports a login that needs signing in again and leaves the file alone', async () => {
    writeCredentials('old-access', Date.now() - 60_000);
    tokenReply = {
      status: 400,
      body: { error: 'invalid_grant', error_description: 'Refresh token revoked.' },
    };

    const before = readFileSync(credentialsPath, 'utf8');
    const result = await read('next-access');

    expect(result).toMatchObject({ status: 'error', signInRequired: true, limits: [] });
    expect(result?.errorMessage).toContain('/login');
    expect(readFileSync(credentialsPath, 'utf8')).toBe(before);

    const json = await queryUsageJson(
      { protocolVersion: PROVIDER_USAGE_PROTOCOL_VERSION, family: 'claude-code' },
      {
        signal: AbortSignal.timeout(5000),
        fetch: usageFetch('next-access'),
      },
    );

    expect(json).toMatchObject({
      ok: true,
      account: { status: 'error', errorCode: 'SIGN_IN_REQUIRED', credentialSource: 'claude-code' },
    });
    expect(JSON.stringify(json)).not.toMatch(/old-access|old-refresh|fixture-tier/);
  });

  it('keeps the login when the token endpoint fails for now, without retrying in a loop', async () => {
    writeCredentials('old-access', Date.now() - 60_000);
    tokenReply = { status: 503, body: { error: 'temporarily_unavailable' } };

    const before = readFileSync(credentialsPath, 'utf8');
    const result = await read('next-access');

    expect(result).toMatchObject({
      status: 'error',
      errorMessage: 'OAuth token expired or invalid',
    });
    expect(result?.signInRequired).toBeUndefined();
    expect(tokenRequests).toHaveLength(1);
    expect(readFileSync(credentialsPath, 'utf8')).toBe(before);
  });
});
