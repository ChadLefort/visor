import { open } from 'node:fs/promises';
import { resolve } from 'node:path';

import { parse } from 'yaml';

import { jiraSiteOrigin } from '~/server/integrations/external-links';
import { homeDirectory } from '~/server/runtime/home';

const MAX_CONFIG_BYTES = 64 * 1024;

const configScalar = (raw: string, key: string): unknown => {
  if (Buffer.byteLength(raw) > MAX_CONFIG_BYTES) return undefined;

  const pattern = new RegExp(`^${key}\\s*:`);
  const matches = raw.split(/\r?\n/).filter((line) => pattern.test(line));

  if (matches.length !== 1) return undefined;

  const scalar = matches[0]?.replace(new RegExp(`^${key}\\s*:\\s*`), '');

  if (!scalar || scalar.length > 2048) return undefined;

  try {
    return parse(scalar, { maxAliasCount: 0 });
  } catch {
    return undefined;
  }
};

const readBoundedConfig = async (path: string) => {
  const file = await open(path, 'r');

  try {
    const info = await file.stat();

    if (!info.isFile() || info.size > MAX_CONFIG_BYTES) return '';

    const buffer = Buffer.alloc(MAX_CONFIG_BYTES + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);

    return bytesRead > MAX_CONFIG_BYTES ? '' : buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await file.close();
  }
};

export type CliLogin = { url: string; email: string };

const cliLoginIn = (raw: string): CliLogin | undefined => {
  const url = jiraSiteOrigin(configScalar(raw, 'server'));
  const email = configScalar(raw, 'login');

  return url && typeof email === 'string' && /^[^\s@]+@[^\s@]+$/.test(email)
    ? { url, email }
    : undefined;
};

const configPath = () =>
  process.env.JIRA_CONFIG_FILE
    ? resolve(process.env.JIRA_CONFIG_FILE)
    : resolve(
        process.env.XDG_CONFIG_HOME || resolve(homeDirectory(), '.config'),
        '.jira',
        '.config.yml',
      );

export const readCliLogin = async (path = configPath()) =>
  cliLoginIn(await readBoundedConfig(path).catch(() => ''));
