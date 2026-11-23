import { join } from 'node:path';

import { isMissing } from '@visor/shared/fs-errors';

import { privateFilePath, readPrivateFile } from '@/server/files/private-files';
import { writeFileAtomic } from '@/server/files/write-atomic';

const FILE = 'local.json';
const LIMIT = 128 * 1024;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** This machine's own settings, which dotfiles leave alone; none before the profile has them. */
export const readLocalFile = async (root: string, uid: number) => {
  const text = await readPrivateFile(join(root, FILE), uid, LIMIT).catch((error: unknown) => {
    if (isMissing(error)) return undefined;

    throw error;
  });

  if (text === undefined) return undefined;

  const value: unknown = JSON.parse(text);

  if (!isObject(value) || value.version !== 1 || !isObject(value.settings))
    throw new Error('local.json has an unknown format.');

  return value.settings;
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

/**
 * This machine's settings for a reader that can't wait for the backend, like the Mac app as its
 * window opens. Whatever doesn't read is none, and each field is the caller's to check.
 */
export const readMachineSettings = async (root: string): Promise<Record<string, unknown>> => {
  const value: unknown = await Bun.file(join(root, FILE))
    .json()
    .catch(() => undefined);

  return isObject(value) && isObject(value.settings) ? value.settings : {};
};
