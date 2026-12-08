import { join } from 'node:path';

import { writeFileAtomic } from '@visor/shared/files/write-atomic.node';
import { isMissing } from '@visor/shared/fs-errors';
import { parseOrThrow } from '@visor/shared/wire';

import { privateFilePath, readPrivateFile } from '~/server/files/private-files';

import { ConfigFileError, parseSettingsJson } from './config-file';
import { LOCAL_FILE, LocalFileSchema } from './machine-settings';

const LIMIT = 128 * 1024;

const settingsOf = (text: string) =>
  parseOrThrow(
    LocalFileSchema,
    parseSettingsJson(text),
    () => new ConfigFileError('It has an unknown format.', 1, 1),
  ).settings;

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
