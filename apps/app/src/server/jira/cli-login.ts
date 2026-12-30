import { resolve } from 'node:path';

import { parse } from 'yaml';
import * as z from 'zod/mini';

import { jiraSiteOrigin } from '~/server/integrations/external-links';
import { homeDirectory } from '~/server/runtime/home';

const MAX_CONFIG_BYTES = 64 * 1024;

const ConfigSchema = z.object({
  server: z.string(),
  login: z.string().check(z.regex(/^[^\s@]+@[^\s@]+$/)),
});

export type CliLogin = { url: string; email: string };

const configPath = () =>
  process.env.JIRA_CONFIG_FILE
    ? resolve(process.env.JIRA_CONFIG_FILE)
    : resolve(
        process.env.XDG_CONFIG_HOME || resolve(homeDirectory(), '.config'),
        '.jira',
        '.config.yml',
      );

export const readCliLogin = async (path = configPath()): Promise<CliLogin | undefined> => {
  const file = Bun.file(path);

  if (file.size > MAX_CONFIG_BYTES) return undefined;

  try {
    const { server, login } = ConfigSchema.parse(parse(await file.text()));
    const url = jiraSiteOrigin(server);

    return url ? { url, email: login } : undefined;
  } catch {
    return undefined;
  }
};
