import { lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { withJsonFileLock, writeJsonFile } from '@visor/cli-shared/json-file';
import { z } from 'zod';

import type { UsageRequestOptions } from '../request';
import type { KeychainCredentials } from '../types';
import { readJsonFile } from './json';

// Claude Code's OAuth client, as Pi's pi-ai and CodexBar refresh it.
const CLAUDE_TOKEN_URL = 'https://platform.claude.com/v1/oauth/token';
const CLAUDE_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const REFRESH_WINDOW_MS = 5 * 60_000;
const REFRESH_TIMEOUT_MS = 30_000;

type ClaudeCodeRefresh = KeychainCredentials | 'sign-in-required' | null;

// Loose, so a rewrite keeps every field Claude Code wrote, such as its scopes and plan.
const CredentialsSchema = z.looseObject({
  claudeAiOauth: z.looseObject({
    accessToken: z.string().min(1),
    refreshToken: z.string().nullish(),
    expiresAt: z.number().nullish(),
  }),
});

const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive(),
});

const TokenErrorSchema = z.object({ error: z.string().optional() });

type Credentials = z.infer<typeof CredentialsSchema>;

export const claudeCodeCredentialsPath = () =>
  join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), '.credentials.json');

const readCredentials = (path: string) => {
  const credentials = CredentialsSchema.safeParse(readJsonFile(path));

  return credentials.success ? credentials.data : null;
};

const toLogin = ({ claudeAiOauth }: Credentials): KeychainCredentials => ({
  accessToken: claudeAiOauth.accessToken,
  refreshToken: claudeAiOauth.refreshToken ?? '',
  expiresAt: claudeAiOauth.expiresAt ?? 0,
});

// A refresh token that's expired, revoked or otherwise dead gets invalid_grant (RFC 6749 5.2).
const signedOut = async (response: Response) => {
  if (response.status !== 400 && response.status !== 401) return false;

  const body = TokenErrorSchema.safeParse(await response.json().catch(() => null));

  return body.success && body.data.error?.toLowerCase() === 'invalid_grant';
};

// Compare and save: when Claude Code changed its login meanwhile, the one on disk wins.
const saveRefresh = (
  path: string,
  used: Credentials,
  refreshed: z.infer<typeof TokenResponseSchema>,
): ClaudeCodeRefresh => {
  const current = readCredentials(path);

  if (!current) return null;

  if (
    current.claudeAiOauth.accessToken !== used.claudeAiOauth.accessToken ||
    current.claudeAiOauth.refreshToken !== used.claudeAiOauth.refreshToken
  ) {
    return toLogin(current);
  }

  // A refresh can rotate the refresh token, which signs Claude Code out unless it's written back.
  const next = {
    ...current,
    claudeAiOauth: {
      ...current.claudeAiOauth,
      accessToken: refreshed.access_token,
      refreshToken: refreshed.refresh_token ?? current.claudeAiOauth.refreshToken,
      expiresAt: Date.now() + Math.round(refreshed.expires_in * 1000),
    },
  };

  try {
    const stat = lstatSync(path);

    if (!stat.isFile() || stat.nlink !== 1) return null;

    writeJsonFile(path, next, stat.mode & 0o777);
  } catch {
    return null;
  }

  return toLogin(next);
};

const refreshUnderLock = async (
  path: string,
  usedToken: string,
  options: UsageRequestOptions,
  throwIfCompromised: () => void,
): Promise<ClaudeCodeRefresh> => {
  const stored = readCredentials(path);

  if (!stored) return 'sign-in-required';

  // Claude Code or another reader got here first.
  if (stored.claudeAiOauth.accessToken !== usedToken) return toLogin(stored);

  const refreshToken = stored.claudeAiOauth.refreshToken;

  if (!refreshToken) return 'sign-in-required';

  const response = await (options.fetch ?? fetch)(CLAUDE_TOKEN_URL, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: CLAUDE_CLIENT_ID,
    }),
    signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS),
  }).catch(() => null);

  if (!response) return null;

  if (response.ok) {
    const refreshed = TokenResponseSchema.safeParse(await response.json().catch(() => null));

    if (!refreshed.success) return null;

    throwIfCompromised();

    return saveRefresh(path, stored, refreshed.data);
  }

  if (!(await signedOut(response))) return null;

  const current = readCredentials(path);

  return current && current.claudeAiOauth.accessToken !== usedToken
    ? toLogin(current)
    : 'sign-in-required';
};

const running = new Map<string, Promise<ClaudeCodeRefresh>>();

export const claudeCodeLoginExpiresSoon = (expiresAt: number, now = Date.now()) =>
  expiresAt > 0 && expiresAt <= now + REFRESH_WINDOW_MS;

/**
 * Refreshes Claude Code's credentials file and writes the rotated tokens back in its own shape.
 * Gives the login to use, `'sign-in-required'` when it's gone for good, or null when the refresh
 * failed and may work later. Never touches the macOS Keychain.
 */
export const refreshClaudeCodeLogin = (usedToken: string, options: UsageRequestOptions = {}) => {
  const path = claudeCodeCredentialsPath();
  const pending = running.get(path);

  if (pending) return pending;

  const next = withJsonFileLock(path, (throwIfCompromised) =>
    refreshUnderLock(path, usedToken, options, throwIfCompromised),
  ).finally(() => running.delete(path));

  running.set(path, next);

  return next;
};
