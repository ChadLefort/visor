import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BACKUP_NAME,
  type BackupMade,
  type BackupRecord,
  BackupRecordSchema,
} from '@visor/shared/backups';
import { BUILD_COMMIT } from '@visor/shared/build-version';

import { backupParts, type BackupSources, entriesOf, sizeOf } from './contents';
import {
  backupsFolder,
  checkInside,
  cloneCopy,
  currentStash,
  isFolder,
  makePrivateFolder,
  moveEntry,
  type Platform,
  stamp,
} from './folders';
import { readRecord, writeRecord } from './records';

/** Whose files a backup or restore works on, and the clock that names what it makes. */
export type BackupPlace = BackupSources & { platform: Platform; now: () => Date };

/** Backups and restores wait while a fresh-user trial has the real files set aside. */
export const refuseDuringTrial = async (home: string) => {
  if (await currentStash(home))
    throw new Error('A fresh-user trial is stashed. Run bun run profile fresh restore first.');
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

/** A backup's folder, once its name is one and it's there. */
export const backupFolder = async (home: string, name: string) => {
  const folder = join(backupsFolder(home), name);

  if (!BACKUP_NAME.test(name) || !(await isFolder(folder)))
    throw new Error(`There is no backup named ${name}.`);

  checkInside(home, folder);

  return folder;
};

// The commit in `0.1.0 (abc123def)`, or a bare commit as the profile tool reads one.
const commitOf = (build: string | undefined) => {
  const commit = build && (/\(([^()]+)\)$/.exec(build)?.[1] ?? build);

  return commit && BUILD_COMMIT.test(commit) ? commit : undefined;
};

const copyParts = async (place: BackupPlace, into: string) => {
  let copied = 0;

  for (const part of backupParts(place))
    for (const entry of await entriesOf(part.live, part)) {
      await cloneCopy(
        place.home,
        place.platform,
        join(part.live, entry),
        join(into, part.at, entry),
      );
      copied += 1;
    }

  return copied;
};

/**
 * Copies the profile, less its log, locks and sockets, and what Visor needs from Pi's folder into
 * a new backup named for now and the build. Nothing is left behind when it fails.
 */
export const createBackup = async (place: BackupPlace, made: BackupMade, build?: string) => {
  await refuseDuringTrial(place.home);

  const at = place.now();
  const name = [stamp(at), commitOf(build)].filter(Boolean).join('-');
  const folder = join(backupsFolder(place.home), name);
  const partial = `${folder}.partial`;

  checkInside(place.home, partial);
  await makePrivateFolder(partial);

  try {
    if (!(await copyParts(place, partial))) throw new Error('There is nothing to back up yet.');

    const record: BackupRecord = { made, at: at.toISOString(), ...(build ? { build } : {}) };

    await writeRecord(join(partial, 'backup.json'), record);
    await moveEntry(partial, folder);
  } catch (error) {
    // Only the unfinished copy this call made.
    await rm(partial, { recursive: true, force: true });
    throw error;
  }

  return { name, folder };
};

const STAMP = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/;

// A backup the profile tool made before backups said who made them: its name has the rest.
const recordFromName = (name: string): BackupRecord => {
  const [, ...parts] = STAMP.exec(name) ?? [];
  const [year = 0, month = 1, day = 1, hours = 0, minutes = 0, seconds = 0] = parts.map(Number);
  const commit = name.slice(16);

  return {
    made: 'manual',
    at: new Date(year, month - 1, day, hours, minutes, seconds).toISOString(),
    ...(commit ? { build: commit } : {}),
  };
};

/** Each backup with who made it, from which build, when, and the bytes it holds, oldest first. */
export const readBackups = async (home: string) =>
  Promise.all(
    (await backupNames(home)).map(async (name) => {
      const folder = join(backupsFolder(home), name);

      return {
        name,
        ...(readRecord(join(folder, 'backup.json'), BackupRecordSchema) ?? recordFromName(name)),
        size: await sizeOf(folder),
      };
    }),
  );

/** Deletes one backup the owner chose. */
export const deleteBackup = async (home: string, name: string) => {
  await rm(await backupFolder(home, name), { recursive: true });
};

/**
 * Deletes all but the newest `keep` backups, or only of those made one way when `made` says.
 * Replaced folders are kept.
 */
export const pruneBackups = async (home: string, keep: number, made?: BackupMade) => {
  if (!Number.isInteger(keep) || keep < 1)
    throw new Error('Say how many to keep: prune --keep N, with N at least 1.');

  const names = made
    ? (await readBackups(home)).filter((item) => item.made === made).map((item) => item.name)
    : await backupNames(home);

  const doomed = names.slice(0, Math.max(0, names.length - keep));

  for (const name of doomed) await deleteBackup(home, name);

  return { doomed, total: names.length };
};
