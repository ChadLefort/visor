import { lstat, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { BACKUP_NAME } from '@visor/shared/backups';

import {
  backupsFolder,
  checkInside,
  cloneCopy,
  currentStash,
  exists,
  inside,
  isFolder,
  makePrivateFolder,
  moveEntry,
  PI_AGENT,
  type Platform,
  stamp,
  VISOR_PROFILE,
} from './folders';

/** Whose files a backup or restore works on, and the clock that names what it makes. */
export type BackupPlace = { home: string; platform: Platform; now: () => Date };

/** What a backup holds, as paths from home. */
const BACKUP_PARTS = [VISOR_PROFILE, PI_AGENT];

/** Backups and restores wait while a fresh-user trial has the real files set aside. */
export const refuseDuringTrial = async (home: string) => {
  if (await currentStash(home))
    throw new Error('A fresh-user trial is stashed. Run bun run profile fresh restore first.');
};

const presentParts = async (folder: string) => {
  const present: string[] = [];

  for (const part of BACKUP_PARTS) if (await exists(join(folder, part))) present.push(part);

  return present;
};

/** The finished backups, oldest first. Unfinished ones and replaced folders aren't listed. */
export const backupNames = async (home: string) => {
  const names = (await readdir(backupsFolder(home)).catch((): string[] => [])).filter((name) =>
    BACKUP_NAME.test(name),
  );

  const folders: string[] = [];

  for (const name of names.sort())
    if (await isFolder(join(backupsFolder(home), name))) folders.push(name);

  return folders;
};

/** Copies what there is of the profile and Pi's folder into a new backup, named for now and `build`. */
export const createBackup = async ({ home, platform, now }: BackupPlace, build?: string) => {
  await refuseDuringTrial(home);

  const parts = await presentParts(home);

  if (!parts.length) throw new Error(`There is no ~/${VISOR_PROFILE} or ~/${PI_AGENT} to back up.`);

  const name = [stamp(now()), build].filter(Boolean).join('-');
  const folder = join(backupsFolder(home), name);
  const partial = `${folder}.partial`;

  checkInside(home, partial);
  await makePrivateFolder(partial);

  for (const part of parts) await cloneCopy(home, platform, join(home, part), join(partial, part));

  checkInside(home, folder);
  await moveEntry(partial, folder);

  return { name, folder, parts };
};

const size = async (path: string): Promise<number> => {
  const info = await lstat(path);

  if (!info.isDirectory()) return info.size;

  const entries = await readdir(path);
  const sizes = await Promise.all(entries.map((entry) => size(join(path, entry))));

  return info.size + sizes.reduce((total, next) => total + next, 0);
};

/** Each backup with the bytes it holds, oldest first. */
export const readBackups = async (home: string) =>
  Promise.all(
    (await backupNames(home)).map(async (name) => ({
      name,
      size: await size(join(backupsFolder(home), name)),
    })),
  );

const putInPlace = async (home: string, staged: string[], replaced: string) => {
  for (const part of staged) {
    const current = join(home, part);

    if (await exists(current)) await moveEntry(current, join(replaced, part));

    await moveEntry(`${current}.restoring`, current);
  }
};

/**
 * Puts a backup in place. What it replaces is moved aside into `replaced-<time>`, never deleted,
 * and the backup stays as it was. Returns that folder and the parts put back.
 */
export const restoreFromBackup = async ({ home, platform, now }: BackupPlace, name: string) => {
  const folder = join(backupsFolder(home), name);

  if (!BACKUP_NAME.test(name) || !(await isFolder(folder)))
    throw new Error(`There is no backup named ${name}.`);

  await refuseDuringTrial(home);

  const parts = await presentParts(folder);

  if (!parts.length) throw new Error(`${name} holds nothing to restore.`);

  const replaced = join(backupsFolder(home), `replaced-${stamp(now())}`);

  checkInside(home, replaced);
  await makePrivateFolder(replaced);

  // Copied beside its place first, so a failed copy leaves the profile as it was.
  for (const part of parts)
    await cloneCopy(home, platform, join(folder, part), join(home, `${part}.restoring`));

  await putInPlace(home, parts, replaced);

  return { replaced, parts };
};

/** Deletes all but the newest `keep` backups. Replaced folders are kept. */
export const pruneBackups = async (home: string, keep: number) => {
  if (!Number.isInteger(keep) || keep < 1)
    throw new Error('Say how many to keep: prune --keep N, with N at least 1.');

  const names = await backupNames(home);
  const doomed = names.slice(0, Math.max(0, names.length - keep));

  for (const name of doomed) {
    const folder = join(backupsFolder(home), name);

    if (!inside(backupsFolder(home), folder)) throw new Error(`${folder} isn't a backup.`);

    checkInside(home, folder);
    await rm(folder, { recursive: true });
  }

  return { doomed, total: names.length };
};
