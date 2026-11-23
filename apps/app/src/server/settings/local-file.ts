import { join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';

import { privateFilePath, readPrivateFile } from '@/server/files/private-files';
import { writeFileAtomic } from '@/server/files/write-atomic';

import { ConfigFileError, parseSettingsJson } from './config-file';
import { isObject, LOCAL_FILE } from './machine-settings';

const LIMIT = 128 * 1024;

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
  const path = join(root, LOCAL_FILE);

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
    await privateFilePath(join(root, LOCAL_FILE), uid),
    `${JSON.stringify({ version: 1, settings }, null, 2)}\n`,
  );
