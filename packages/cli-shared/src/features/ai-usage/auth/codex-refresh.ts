import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { decodeJwtPayload } from '@visor/cli-shared/utils/jwt';
import { z } from 'zod';

import type { UsageRequestOptions } from '../request';
import { createFileRefresher, replaceCredentialFile, settleRefresh } from './credential-file';
import { readJsonFile } from './json';

// What Codex itself refreshes with, from codex-rs/login/src/auth/manager.rs.
const CODEX_TOKEN_URL = 'https://auth.openai.com/oauth/token';
const CODEX_CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann';
const REFRESH_WINDOW_MS = 5 * 60_000;
const REFRESH_TIMEOUT_MS = 45_000;

const SIGNED_OUT_CODES = [
  'refresh_token_expired',
  'refresh_token_reused',
  'refresh_token_invalidated',
];

export type CodexLogin = { accessToken: string; accountId: string };

type CodexRefresh = CodexLogin | 'sign-in-required' | null;

type RefreshReason = 'proactive_expiry' | 'unauthorized_recovery';

// Loose, so a rewrite keeps every field Codex wrote.
const CodexAuthSchema = z.looseObject({
  auth_mode: z.string().nullish(),
  tokens: z.looseObject({
    access_token: z.string().min(1),
    // A login without one reads usage until its token runs out, then needs signing in again.
    refresh_token: z.string().optional(),
    account_id: z.string().nullish(),
    oauth_provenance: z.looseObject({ issuer: z.string(), client_id: z.string() }).nullish(),
  }),
});

const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  id_token: z.string().min(1).optional(),
});

const TokenErrorSchema = z.object({
  error: z.union([z.string(), z.object({ code: z.string().optional() })]).optional(),
  code: z.string().optional(),
});

type CodexAuth = z.infer<typeof CodexAuthSchema>;

type TokenResponse = z.infer<typeof TokenResponseSchema>;

const readCodexAuth = (authPath: string) => {
  const auth = CodexAuthSchema.safeParse(readJsonFile(authPath));

  return auth.success ? auth.data : null;
};

const toLogin = ({ tokens }: CodexAuth): CodexLogin => ({
  accessToken: tokens.access_token,
  accountId: tokens.account_id ?? '',
});

/** The Codex CLI's login file, when there is one. `CODEX_HOME` moves it, as it does for Codex. */
export const findCodexAuth = () => {
  const path = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'auth.json');

  return existsSync(path) ? path : null;
};

/** The Codex CLI's login in `authPath`, or null when it holds none. */
export const readCodexLogin = (authPath: string) => {
  const auth = readCodexAuth(authPath);

  return auth ? toLogin(auth) : null;
};

// A login can record the issuer it came from; Codex refreshes there, and so does this, over HTTPS.
const tokenEndpoint = ({ tokens }: CodexAuth) => {
  const provenance = tokens.oauth_provenance;

  if (!provenance) return { url: CODEX_TOKEN_URL, clientId: CODEX_CLIENT_ID };

  const url = URL.parse(`${provenance.issuer.replace(/\/+$/, '')}/oauth/token`);

  return url?.protocol === 'https:' ? { url: url.href, clientId: provenance.client_id } : null;
};

const tokenErrorCode = async (response: Response) => {
  const body = TokenErrorSchema.safeParse(
    await response
      .json()
      .catch(() => /* Unparseable token errors cannot establish a revocation code. */ null),
  );

  if (!body.success) return undefined;

  const { error, code } = body.data;

  return (typeof error === 'string' ? error : (error?.code ?? code))?.toLowerCase();
};

// Codex treats these as a login that's gone for good; anything else may work on a later try.
const signedOut = async (response: Response) => {
  const code = await tokenErrorCode(response);

  return (
    response.status === 401 ||
    (code !== undefined && SIGNED_OUT_CODES.includes(code)) ||
    (response.status === 400 && code === 'invalid_grant')
  );
};

const requestRefresh = (
  endpoint: { url: string; clientId: string },
  refreshToken: string,
  reason: RefreshReason,
  options: UsageRequestOptions,
) =>
  (options.fetch ?? fetch)(endpoint.url, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_id: endpoint.clientId,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      refresh_reason: reason,
    }),
    signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
  });

// Compare and save, as Codex does: when the login changed meanwhile, the one on disk wins.
const saveRefresh = (authPath: string, used: CodexAuth, refreshed: TokenResponse): CodexRefresh => {
  const current = readCodexAuth(authPath);

  if (!current) return null;

  if (
    current.tokens.access_token !== used.tokens.access_token ||
    current.tokens.refresh_token !== used.tokens.refresh_token
  )
    return toLogin(current);

  // OpenAI rotates refresh tokens, so Codex is signed out unless the new ones are written back.
  const saved = replaceCredentialFile(authPath, {
    ...current,
    tokens: {
      ...current.tokens,
      access_token: refreshed.access_token,
      ...(refreshed.refresh_token && { refresh_token: refreshed.refresh_token }),
      ...(refreshed.id_token && { id_token: refreshed.id_token }),
    },
    last_refresh: new Date().toISOString(),
  });

  return saved ? { ...toLogin(current), accessToken: refreshed.access_token } : null;
};

const refreshUnderLock = async (
  authPath: string,
  usedToken: string,
  reason: RefreshReason,
  options: UsageRequestOptions,
  throwIfCompromised: () => void,
): Promise<CodexRefresh> => {
  const auth = readCodexAuth(authPath);

  if (!auth) return 'sign-in-required';

  // Codex or another reader got here first.
  if (auth.tokens.access_token !== usedToken) return toLogin(auth);

  if (!auth.tokens.refresh_token || (auth.auth_mode && auth.auth_mode !== 'chatgpt'))
    return 'sign-in-required';

  const endpoint = tokenEndpoint(auth);

  if (!endpoint) return null;

  const request = requestRefresh(endpoint, auth.tokens.refresh_token, reason, options);

  return settleRefresh(request, throwIfCompromised, {
    tokens: TokenResponseSchema,
    signedOut,
    save: (tokens) => saveRefresh(authPath, auth, tokens),
    afterSignOut: () => {
      const current = readCodexAuth(authPath);

      return current && current.tokens.access_token !== usedToken
        ? toLogin(current)
        : 'sign-in-required';
    },
  });
};

const refreshFile = createFileRefresher<CodexRefresh>();

export const codexLoginExpiresSoon = (accessToken: string, now = Date.now()) => {
  const expiresAt = decodeJwtPayload(accessToken)?.exp;

  return typeof expiresAt === 'number' && expiresAt * 1000 <= now + REFRESH_WINDOW_MS;
};

/**
 * Refreshes the Codex CLI login in `authPath` and writes the rotated tokens back as Codex would.
 * Gives the login to use, `'sign-in-required'` when it's gone for good, or null when the refresh
 * failed and may work later. Concurrent calls share one refresh.
 */
export const refreshCodexLogin = (
  authPath: string,
  usedToken: string,
  reason: RefreshReason,
  options: UsageRequestOptions = {},
): Promise<CodexRefresh> =>
  refreshFile(authPath, (throwIfCompromised) =>
    refreshUnderLock(authPath, usedToken, reason, options, throwIfCompromised),
  );
