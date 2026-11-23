import { join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';

import { privateFilePath, readPrivateFile } from '@/server/files/private-files';
import { writeFileAtomic } from '@/server/files/write-atomic';

import { ConfigFileError, parseSettingsJson } from './config-file';

const FILE = 'local.json';
const LIMIT = 128 * 1024;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const settingsOf = (text: string) => {
  const value = parseSettingsJson(text);

  if (!isObject(value) || value.version !== 1 || !isObject(value.settings))
    throw new ConfigFileError('It has an unknown format.', 1, 1);

  return value.settings;
};

/**
 * This machine's own settings, which dotfiles leave alone; none before the profile has them. A
 * problem names local.json, and the line when it has one.
 */
export const readLocalFile = async (root: string, uid: number) => {
  const path = join(root, FILE);

  try {
    return settingsOf(await readPrivateFile(path, uid, LIMIT));
  } catch (error) {
    if (isMissing(error)) return undefined;

    const problem = error instanceof ConfigFileError ? error : undefined;

    throw new ConfigFileError(
      problem?.message ?? (error instanceof Error ? error.message : String(error)),
      problem?.line,
      problem?.column,
      path,
    );
  }
};

export const writeLocalFile = async (
  root: string,
  uid: number,
  settings: Record<string, unknown>,
) =>
  writeFileAtomic(
    await privateFilePath(join(root, FILE), uid),
    `${JSON.stringify({ version: 1, settings }, null, 2)}\n`,
  );

const readJson = (path: string): Promise<unknown> =>
  Bun.file(path)
    .json()
    .catch(() => undefined);

/**
 * This machine's settings for a reader that can't wait for the backend, like the Mac app as its
 * window opens. Before the backend first splits a profile's settings, they're still in the old
 * config.json. Whatever doesn't read is none, and each field is the caller's to check.
 */
export const readMachineSettings = async (root: string): Promise<Record<string, unknown>> => {
  const local = await readJson(join(root, FILE));

  if (isObject(local)) return isObject(local.settings) ? local.settings : {};

  const old = await readJson(join(root, 'config.json'));

  return isObject(old) && old.version === 1 && isObject(old.settings) ? old.settings : {};
};
