import { existsSync } from 'node:fs';

import { runCapture } from '@visor/cli-shared/process/shell';
import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import type { KeychainCredentials } from '../types';
import { claudeCodeCredentialsPath } from './claude-code-refresh';
import { readJsonFile } from './json';

const CLAUDE_CODE_KEYCHAIN_SERVICE = 'Claude Code-credentials';

// oxlint-disable-next-line visor/comments -- a Keychain prompt nobody answers never ends on its own
// A Keychain prompt nobody answers would hold the read forever, so it gives up after five seconds.
const readClaudeKeychainJson = async (
  signal?: AbortSignal,
): Promise<Record<string, unknown> | null> => {
  const timeout = AbortSignal.timeout(5000);

  const result = await runCapture(
    'security',
    ['find-generic-password', '-s', CLAUDE_CODE_KEYCHAIN_SERVICE, '-w'],
    { signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
  );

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

export const getClaudeKeychainToken = async (
  signal?: AbortSignal,
): Promise<KeychainCredentials | null> =>
  parseClaudeCredentials(await readClaudeKeychainJson(signal));

// On Linux Claude Code keeps its login in a file rather than the Keychain, so reading it never prompts.
export const readClaudeCodeFileToken = (): KeychainCredentials | null =>
  parseClaudeCredentials(readJsonFile(claudeCodeCredentialsPath()));

export const claudeCodeLoginAvailable = () =>
  process.platform === 'darwin' || existsSync(claudeCodeCredentialsPath());
