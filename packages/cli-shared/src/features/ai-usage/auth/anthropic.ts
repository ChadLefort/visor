import { existsSync } from 'node:fs';

import { runCapture } from '@visor/cli-shared/process/shell';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { KeychainCredentials } from '../types';
import { claudeCodeCredentialsPath } from './claude-code-refresh';
import { readJsonFile } from './json';

const ANTHROPIC_CLIENT_ID = '9d1c250a-e61b-44d9-88ed-5944d1962f5e';
const CLAUDE_CODE_KEYCHAIN_SERVICE = 'Claude Code-credentials';

const writeClaudeKeychainBlob = async (blob: Record<string, unknown>): Promise<boolean> => {
  const result = await runCapture('security', [
    'add-generic-password',
    '-s',
    CLAUDE_CODE_KEYCHAIN_SERVICE,
    '-w',
    JSON.stringify(blob),
    '-U',
  ]);

  return result.exitCode === 0;
};

const readClaudeKeychainJson = async (): Promise<Record<string, unknown> | null> => {
  const result = await runCapture('security', [
    'find-generic-password',
    '-s',
    CLAUDE_CODE_KEYCHAIN_SERVICE,
    '-w',
  ]);

  if (result.exitCode !== 0 || !result.stdout.trim()) return null;

  try {
    return z.safeParse(JsonObjectSchema, JSON.parse(result.stdout.trim())).data ?? null;
  } catch {
    return null;
  }
};

const parseClaudeCredentials = (
  json: Record<string, unknown> | null,
): KeychainCredentials | null => {
  if (!json) return null;

  const oauth = z.safeParse(JsonObjectSchema, json.claudeAiOauth).data;
  const accessToken = oauth?.accessToken;

  if (typeof accessToken !== 'string' || !accessToken) return null;

  const scopes: unknown[] = Array.isArray(oauth.scopes) ? oauth.scopes : [];

  if (scopes.length > 0 && !scopes.includes('user:profile')) return null;

  return {
    accessToken,
    refreshToken: typeof oauth.refreshToken === 'string' ? oauth.refreshToken : '',
    expiresAt: typeof oauth.expiresAt === 'number' ? oauth.expiresAt : 0,
  };
};

export const getClaudeKeychainToken = async (): Promise<KeychainCredentials | null> =>
  parseClaudeCredentials(await readClaudeKeychainJson());

// On Linux Claude Code keeps its login in a file rather than the Keychain, so reading it never prompts.
export const readClaudeCodeFileToken = (): KeychainCredentials | null =>
  parseClaudeCredentials(readJsonFile(claudeCodeCredentialsPath()));

export const claudeCodeLoginAvailable = () =>
  process.platform === 'darwin' || existsSync(claudeCodeCredentialsPath());

export const refreshClaudeKeychainToken = async (): Promise<KeychainCredentials | null> => {
  const json = await readClaudeKeychainJson();

  if (!json) return null;

  try {
    const oauth = z.safeParse(JsonObjectSchema, json.claudeAiOauth).data;
    const refreshToken = oauth?.refreshToken;

    if (typeof refreshToken !== 'string' || !refreshToken) return null;

    const response = await fetch('https://console.anthropic.com/v1/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
        client_id: ANTHROPIC_CLIENT_ID,
      }),
    });

    if (!response.ok) return null;

    const data = z.safeParse(JsonObjectSchema, await response.json()).data;
    const accessToken = data?.access_token;

    if (typeof accessToken !== 'string' || !accessToken) return null;

    const nextRefreshToken =
      typeof data.refresh_token === 'string' ? data.refresh_token : refreshToken;

    const expiresIn = typeof data.expires_in === 'number' ? data.expires_in : 0;
    const expiresAt = Date.now() + expiresIn * 1000;

    json.claudeAiOauth = {
      ...oauth,
      accessToken,
      refreshToken: nextRefreshToken,
      expiresAt,
    };

    const saved = await writeClaudeKeychainBlob(json);

    if (!saved) return null;

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      expiresAt,
    };
  } catch {
    return null;
  }
};
