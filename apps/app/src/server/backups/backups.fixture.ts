import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { hostPlatform } from '@visor/shared/profile/profile-files.node';
import { PI_AGENT } from '@visor/shared/profile/profile-layout';

import type { BackupPlace } from './backups';

export const temporaryHome = async () => {
  const path = await realpath(await mkdtemp(join(tmpdir(), 'visor-backups-')));

  return { path, [Symbol.asyncDispose]: () => rm(path, { recursive: true, force: true }) };
};

/** A place on `home` whose clock moves a second every time it's read. */
export const pretendPlace = (home: string): BackupPlace => {
  let seconds = 0;

  return {
    home,
    agent: join(home, PI_AGENT),
    platform: hostPlatform(),
    now: () => new Date(2026, 10, 20, 9, 0, seconds++),
  };
};

export const put = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};

export const read = (path: string) => readFile(path, 'utf8');
