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
import { fetchConfiguredCodexUsage } from '@visor/cli-shared/features/ai-usage/providers/codex';
import type { UsageFetch } from '@visor/cli-shared/features/ai-usage/request';

const originalCodexHome = process.env.CODEX_HOME;

// A folder this file makes for itself. It is deleted after every test, so it must never be worked
// out from the home folder: run without the test preload, that would be the owner's real ~/.codex.
const codexHome = mkdtempSync(join(tmpdir(), 'visor-codex-'));
const authPath = join(codexHome, 'auth.json');

const jwt = (payload: Record<string, unknown>) =>
  ['e30', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'signature'].join('.');

const inSeconds = (seconds: number) => Math.floor(Date.now() / 1000) + seconds;
const expiredToken = jwt({ exp: inSeconds(-60), n: 'expired' });
const validToken = jwt({ exp: inSeconds(3600), n: 'valid' });
const nextToken = jwt({ exp: inSeconds(864000), n: 'next' });
const nextIdToken = jwt({ email: 'fixture@example.test', n: 'next-id' });

const writeAuth = (accessToken: string) => {
  mkdirSync(codexHome, { recursive: true });
  writeFileSync(
    authPath,
    `${JSON.stringify(
      {
        auth_mode: 'chatgpt',
        OPENAI_API_KEY: null,
        tokens: {
          id_token: jwt({ n: 'old-id' }),
          access_token: accessToken,
          refresh_token: 'old-refresh',
          account_id: 'fixture-account',
          login_owner_id: 'kept-owner',
        },
        last_refresh: '2026-01-01T00:00:00.000000Z',
        agent_identity: { kept: true },
      },
      null,
      2,
    )}\n`,
    { mode: 0o600 },
  );
};

const readAuth = () => JSON.parse(readFileSync(authPath, 'utf8'));

type TokenReply = { status: number; body: unknown; delayMs?: number };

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

    if (tokenReply.delayMs) await Bun.sleep(tokenReply.delayMs);

    return Response.json(tokenReply.body, { status: tokenReply.status });
  },
});

const codexTokenUrl = new URL('/oauth/token', tokenServer.url).href;

const usageBody = {
  rate_limit: { primary_window: { used_percent: 18, limit_window_seconds: 604800 } },
  rate_limit_reset_credits: { available_count: 0 },
};

// The usage API answers only the given token.
const usageFetch =
  (acceptedToken: string, onUnauthorized?: () => void): UsageFetch =>
  async (input, init) => {
    const url = String(input);

    // Codex's own token endpoint, answered by the local fixture.
    if (url === 'https://auth.openai.com/oauth/token') return fetch(codexTokenUrl, init);

    if (url !== 'https://chatgpt.com/backend-api/wham/usage') throw new Error(`Unexpected ${url}`);

    if (new Headers(init?.headers).get('Authorization') === `Bearer ${acceptedToken}`)
      return Response.json(usageBody);

    onUnauthorized?.();

    return new Response(null, { status: 401 });
  };

const refreshBody = (reason: string) => ({
  client_id: 'app_EMoamEEZ73f0CkXaXp7hrann',
  grant_type: 'refresh_token',
  refresh_token: 'old-refresh',
  refresh_reason: reason,
});

describe('Codex CLI login refresh', () => {
  beforeAll(() => {
    process.env.CODEX_HOME = codexHome;
  });

  beforeEach(() => {
    tokenRequests = [];
    tokenReply = {
      status: 200,
      body: { access_token: nextToken, refresh_token: 'next-refresh', id_token: nextIdToken },
    };
  });

  afterEach(() => {
    rmSync(codexHome, { recursive: true, force: true });
  });

  afterAll(() => {
    if (originalCodexHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = originalCodexHome;

    void tokenServer.stop(true);
  });

  it('refreshes an expiring login first and writes the rotated tokens back', async () => {
    writeAuth(expiredToken);

    const before = Date.now();

    const result = await fetchConfiguredCodexUsage({
      fetch: usageFetch(nextToken),
    });

    expect(result).toMatchObject({ status: 'success', limits: [{ percentage: 18 }] });
    expect(tokenRequests).toEqual([
      { contentType: 'application/json', body: refreshBody('proactive_expiry') },
    ]);

    const saved = readAuth();

    expect(saved).toMatchObject({
      auth_mode: 'chatgpt',
      OPENAI_API_KEY: null,
      agent_identity: { kept: true },
      tokens: {
        id_token: nextIdToken,
        access_token: nextToken,
        refresh_token: 'next-refresh',
        account_id: 'fixture-account',
        login_owner_id: 'kept-owner',
      },
    });
    expect(Date.parse(saved.last_refresh)).toBeGreaterThanOrEqual(before - 1000);
    expect(statSync(authPath).mode & 0o777).toBe(0o600);
    expect(readdirSync(codexHome)).toEqual(['auth.json']);
  });

  it('refreshes after a 401 and reads usage again with the new login', async () => {
    writeAuth(validToken);

    const result = await fetchConfiguredCodexUsage({
      fetch: usageFetch(nextToken),
    });

    expect(result.status).toBe('success');
    expect(tokenRequests.map((request) => request.body)).toEqual([
      refreshBody('unauthorized_recovery'),
    ]);
    expect(readAuth().tokens.access_token).toBe(nextToken);
  });

  it('uses the login Codex already refreshed instead of spending the old refresh token', async () => {
    writeAuth(validToken);

    const result = await fetchConfiguredCodexUsage({
      fetch: usageFetch(nextToken, () => writeAuth(nextToken)),
    });

    expect(result.status).toBe('success');
    expect(tokenRequests).toEqual([]);
  });

  it('shares one refresh between concurrent reads', async () => {
    writeAuth(expiredToken);
    tokenReply.delayMs = 50;

    const reads = await Promise.all(
      [0, 1].map(() => fetchConfiguredCodexUsage({ fetch: usageFetch(nextToken) })),
    );

    expect(reads.map((result) => result.status)).toEqual(['success', 'success']);
    expect(tokenRequests).toHaveLength(1);
  });

  it('reports a login that needs signing in again and leaves auth.json alone', async () => {
    writeAuth(expiredToken);
    tokenReply = {
      status: 400,
      body: { error: { code: 'refresh_token_expired', message: 'Refresh token expired.' } },
    };

    const before = readFileSync(authPath, 'utf8');

    const result = await fetchConfiguredCodexUsage({
      fetch: usageFetch(nextToken),
    });

    expect(result).toMatchObject({ status: 'error', signInRequired: true, limits: [] });
    expect(result.errorMessage).toContain('codex login');
    expect(readFileSync(authPath, 'utf8')).toBe(before);

    const json = await queryUsageJson(
      { protocolVersion: 2, family: 'codex' },
      { signal: AbortSignal.timeout(5000), fetch: usageFetch(nextToken) },
    );

    expect(json).toMatchObject({
      ok: true,
      account: { status: 'error', errorCode: 'SIGN_IN_REQUIRED', credentialSource: 'codex-cli' },
    });
    expect(JSON.stringify(json)).not.toMatch(/old-refresh|signature|fixture/);
  });

  it('keeps the login when the token endpoint fails for now, without retrying in a loop', async () => {
    writeAuth(expiredToken);
    tokenReply = { status: 503, body: { error: 'temporarily_unavailable' } };

    const before = readFileSync(authPath, 'utf8');

    const result = await fetchConfiguredCodexUsage({
      fetch: usageFetch(nextToken),
    });

    expect(result).toMatchObject({ status: 'error', errorMessage: 'HTTP 401: Unauthorized' });
    expect(result.signInRequired).toBeUndefined();
    expect(tokenRequests).toHaveLength(1);
    expect(readFileSync(authPath, 'utf8')).toBe(before);
  });
});
