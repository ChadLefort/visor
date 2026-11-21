import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { hostPlatform } from '@/server/files/entries';

import type { BackupPlace } from './backups';
import { PI_AGENT } from './place';

/** A pretend home under the system's temporary folder, removed by `using`'s end. */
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
