import { homedir } from 'node:os';
import { join } from 'node:path';

import { usageText } from '@visor/shared/models/provider-usage';
import { z } from 'zod';

import { readJsonFile } from './json';

const nameOf = (value?: string) => (value && usageText(value)) || undefined;

const NameSchema = z.string().optional().catch(undefined);

const ProfileSchema = z.object({
  account: z.object({ email: NameSchema, email_address: NameSchema }).catch({}),
  organization: z.object({ name: NameSchema }).catch({}),
});

const ClaudeConfigSchema = z.object({
  oauthAccount: z.object({ emailAddress: NameSchema, organizationName: NameSchema }).catch({}),
});

export const accountNameOf = (profile: unknown) => {
  const parsed = ProfileSchema.safeParse(profile);

  if (!parsed.success) return undefined;

  const { account, organization } = parsed.data;

  return nameOf(account.email) ?? nameOf(account.email_address) ?? nameOf(organization.name);
};

export const claudeCodeAccountName = () => {
  const directory = process.env.CLAUDE_CONFIG_DIR;

  try {
    const data = readJsonFile(
      directory ? join(directory, '.claude.json') : join(homedir(), '.claude.json'),
    );

    const { oauthAccount } = ClaudeConfigSchema.parse(data ?? {});

    return nameOf(oauthAccount.emailAddress) ?? nameOf(oauthAccount.organizationName);
  } catch {
    return undefined;
  }
};
