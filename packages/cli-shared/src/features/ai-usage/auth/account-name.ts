import { homedir } from 'node:os';
import { join } from 'node:path';

import { isRecord } from '@visor/shared/json-shape';
import { usageText } from '@visor/shared/models/provider-usage';

import { readJsonFile } from './json';

const nameOf = (value: unknown) => (typeof value === 'string' && usageText(value)) || undefined;

export const accountNameOf = (profile: unknown) => {
  if (!isRecord(profile)) return undefined;

  const account = isRecord(profile.account) ? profile.account : {};
  const organization = isRecord(profile.organization) ? profile.organization : {};

  return nameOf(account.email) ?? nameOf(account.email_address) ?? nameOf(organization.name);
};

export const claudeCodeAccountName = () => {
  const folder = process.env.CLAUDE_CONFIG_DIR;

  try {
    const data = readJsonFile(
      folder ? join(folder, '.claude.json') : join(homedir(), '.claude.json'),
    );

    const account = data && isRecord(data.oauthAccount) ? data.oauthAccount : {};

    return nameOf(account.emailAddress) ?? nameOf(account.organizationName);
  } catch {
    return undefined;
  }
};
