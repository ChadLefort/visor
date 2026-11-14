import { homedir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { withJsonFileLock, writeJsonFile } from '@visor/cli-shared/utils/json-file';
import { isRecord } from '@visor/shared/json-shape';

import { readJsonFile } from './json';

const ANTHROPIC_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const ANTHROPIC_TOKEN_URL = 'https://platform.claude.com/v1/oauth/token';
const EXPIRY_BUFFER_MS = 5 * 60 * 1000;
const MAX_REFRESH_ATTEMPTS = 3;
const MAX_RETRY_DELAY_MS = 30_000;

export type PiAnthropicCredentials = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
};

const getPiAgentDir = () => join(homedir(), '.pi', 'agent');

export const readPiAuthEntry = (
  credentialId: string,
): { type?: string; access?: string; accountId?: string; scopes?: string[] } | null => {
  const data = readJsonFile(join(getPiAgentDir(), 'auth.json'));

  if (!data) return null;

  const entry = data[credentialId] as Record<string, unknown> | undefined;

  if (!entry) return null;

  return {
    type: typeof entry.type === 'string' ? entry.type : undefined,
    access: typeof entry.access === 'string' ? entry.access : undefined,
    accountId: typeof entry.accountId === 'string' ? entry.accountId : undefined,
    scopes: Array.isArray(entry.scopes)
      ? entry.scopes.filter((scope): scope is string => typeof scope === 'string')
      : undefined,
  };
};

const parsePiAnthropicCredentials = (
  data: Record<string, unknown> | null,
): PiAnthropicCredentials | null => {
  const entry = data?.anthropic as Record<string, unknown> | undefined;
  const accessToken = entry?.access;

  if (entry?.type !== 'oauth' || typeof accessToken !== 'string' || !accessToken) return null;

  return {
    accessToken,
    refreshToken: typeof entry.refresh === 'string' ? entry.refresh : '',
    expiresAt: typeof entry.expires === 'number' ? entry.expires : 0,
  };
};

export const readPiAnthropicCredentials = (): PiAnthropicCredentials | null =>
  parsePiAnthropicCredentials(readJsonFile(join(getPiAgentDir(), 'auth.json')));

const shouldRetryRefresh = (response: Response) => {
  const retryHeader = response.headers?.get('x-should-retry');

  if (retryHeader === 'false') return false;

  if (retryHeader === 'true') return true;

  return (
    response.status === 408 ||
    response.status === 409 ||
    response.status === 429 ||
    response.status >= 500
  );
};

const getRetryDelay = (response: Response | null, attempt: number) => {
  const retryAfter = response?.headers?.get('retry-after');

  if (retryAfter) {
    const seconds = Number(retryAfter);
    const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();

    if (Number.isFinite(delay) && delay > 0) return Math.min(delay, MAX_RETRY_DELAY_MS);
  }

  return Math.min(200 * 2 ** attempt, MAX_RETRY_DELAY_MS);
};

const requestRefreshedCredentials = async (refreshToken: string): Promise<Response | null> => {
  const body = JSON.stringify({
    grant_type: 'refresh_token',
    client_id: ANTHROPIC_CLIENT_ID,
    refresh_token: refreshToken,
  });

  for (let attempt = 0; attempt < MAX_REFRESH_ATTEMPTS; attempt++) {
    let response: Response | null = null;

    try {
      response = await fetch(ANTHROPIC_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body,
        signal: AbortSignal.timeout(30_000),
      });

      if (response.ok || !shouldRetryRefresh(response)) return response;
    } catch {
      // Network failures are retried below.
    }

    if (attempt === MAX_REFRESH_ATTEMPTS - 1) return response;

    await sleep(getRetryDelay(response, attempt));
  }

  return null;
};

export const refreshPiAnthropicCredentials = async (
  credentials: PiAnthropicCredentials,
): Promise<PiAnthropicCredentials | null> => {
  if (!credentials.refreshToken) return null;

  const authPath = join(getPiAgentDir(), 'auth.json');

  return withJsonFileLock(authPath, async (throwIfCompromised) => {
    const auth = readJsonFile(authPath);

    if (!auth) return null;

    const current = parsePiAnthropicCredentials(auth);

    if (!current) return null;

    if (current.refreshToken !== credentials.refreshToken) return current;

    const response = await requestRefreshedCredentials(current.refreshToken);

    if (!response?.ok) return null;

    const data: unknown = await response
      .json()
      .catch(() => /* Malformed token JSON cannot replace the saved credential. */ null);

    if (!isRecord(data)) return null;

    const accessToken = data.access_token;
    const expiresIn = data.expires_in;

    if (typeof accessToken !== 'string' || !accessToken || typeof expiresIn !== 'number')
      return null;

    const refreshed: PiAnthropicCredentials = {
      accessToken,
      refreshToken:
        typeof data.refresh_token === 'string' ? data.refresh_token : current.refreshToken,
      expiresAt: Date.now() + expiresIn * 1000 - EXPIRY_BUFFER_MS,
    };

    const entry = auth.anthropic as Record<string, unknown> | undefined;

    auth.anthropic = {
      ...entry,
      type: 'oauth',
      access: refreshed.accessToken,
      refresh: refreshed.refreshToken,
      expires: refreshed.expiresAt,
    };

    throwIfCompromised();

    return writeJsonFile(authPath, auth) ? refreshed : null;
  });
};
