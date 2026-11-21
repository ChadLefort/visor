import { homedir } from 'node:os';
import { join } from 'node:path';

import { isRecord } from '@visor/shared/json-shape';

import { readJsonFile } from './json';

// One short line, as the usage views show an account's name.
const nameOf = (value: unknown) => {
  if (typeof value !== 'string') return undefined;

  const name = value
    .replace(/[\p{Cc}\p{Cf}]+/gu, '')
    .trim()
    .slice(0, 80);

  return name || undefined;
};

/** An Anthropic account's email, or else its organization, from its OAuth profile. */
export const accountNameOf = (profile: unknown) => {
  if (!isRecord(profile)) return undefined;

  const account = isRecord(profile.account) ? profile.account : {};
  const organization = isRecord(profile.organization) ? profile.organization : {};

  return nameOf(account.email) ?? nameOf(account.email_address) ?? nameOf(organization.name);
};

/**
 * The account Claude Code is signed in to, by its email or else its organization, as Claude Code
 * keeps it in its own settings file, read without asking the network.
 */
export const claudeCodeAccountName = () => {
  const folder = process.env.CLAUDE_CONFIG_DIR;

  try {
    const data = readJsonFile(
      folder ? join(folder, '.claude.json') : join(homedir(), '.claude.json'),
    );

    const account = data && isRecord(data.oauthAccount) ? data.oauthAccount : {};

    return nameOf(account.emailAddress) ?? nameOf(account.organizationName);
  } catch {
    // An unreadable settings file leaves the account named by its provider alone.
    return undefined;
  }
};
