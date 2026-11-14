import { open } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';

import { parse } from 'yaml';

import { jiraSiteOrigin } from '@/server/integrations/external-links';

const MAX_CONFIG_BYTES = 64 * 1024;

// One top-level scalar from the CLI config, without trusting the rest of the file.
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
    // An invalid YAML scalar cannot supply a Jira origin or login.

    return undefined;
  }
};

export const parseJiraServer = (raw: string): string | undefined =>
  jiraSiteOrigin(configScalar(raw, 'server'));

/** The account the CLI signs in as, which the REST API pairs with the API token. */
export const parseJiraLogin = (raw: string): string | undefined => {
  const value = configScalar(raw, 'login');

  return typeof value === 'string' && /^[^\s@]+@[^\s@]+$/.test(value) ? value : undefined;
};

const readBoundedConfig = async (path: string, signal?: AbortSignal) => {
  signal?.throwIfAborted();

  const file = await open(path, 'r');

  try {
    const info = await file.stat();

    if (!info.isFile() || info.size > MAX_CONFIG_BYTES) return '';

    const buffer = Buffer.alloc(MAX_CONFIG_BYTES + 1);
    const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);

    signal?.throwIfAborted();

    return bytesRead > MAX_CONFIG_BYTES ? '' : buffer.subarray(0, bytesRead).toString('utf8');
  } finally {
    await file.close();
  }
};

type ConfigOptions = {
  configPath?: string;
  configHome?: string;
  read?: (path: string, signal?: AbortSignal) => Promise<string>;
};

// Runtime supplies the CLI's config home; fixtures never discover the real user's files.
export const createJiraSiteReader = (options: ConfigOptions) =>
  createJiraConfigReader(options, parseJiraServer);

export const createJiraConfigReader = <T>(
  options: ConfigOptions,
  read: (raw: string) => T | undefined,
) => {
  for (const path of [options.configPath, options.configHome]) {
    if (path !== undefined && (!isAbsolute(path) || /\p{Cc}/u.test(path))) {
      throw new Error('The Jira CLI config path must be explicit and absolute.');
    }
  }

  const configPath =
    options.configPath ??
    (options.configHome ? join(options.configHome, '.jira', '.config.yml') : undefined);

  return async (signal?: AbortSignal): Promise<T | undefined> => {
    signal?.throwIfAborted();

    if (!configPath) return undefined;

    try {
      const raw = await (options.read ?? readBoundedConfig)(configPath, signal);

      signal?.throwIfAborted();

      return read(raw);
    } catch {
      // Missing or unreadable Jira configuration leaves the optional metadata absent.

      signal?.throwIfAborted();

      return undefined;
    }
  };
};
