import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import {
  BACKUP_NAME,
  type BackupMade,
  type BackupRecord,
  BackupRecordSchema,
} from '@visor/shared/backups';
import { knownCommit } from '@visor/shared/build-version';
import {
  checkInside,
  cloneCopy,
  isFolder,
  makePrivateFolder,
  moveEntry,
  type Platform,
} from '@visor/shared/profile-files.node';
import { backupsFolder, currentStash } from '@visor/shared/profile-folders.node';
import { stamp, stampedAt } from '@visor/shared/profile-layout';

import { backupParts, type BackupSources, entriesOf, piLeftOut, sizeOf } from './contents';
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
  const name = [stamp(at), knownCommit(build)].filter(Boolean).join('-');
  const folder = join(backupsFolder(place.home), name);
  const partial = `${folder}${PARTIAL}`;

  checkInside(place.home, partial);
  await makePrivateFolder(partial);

  try {
    if (!(await copyParts(place, partial))) throw new Error('There is nothing to back up yet.');

    const record: BackupRecord = {
      made,
      at: at.toISOString(),
      ...(build ? { build } : {}),
      size: await sizeOf(partial),
    };

    await writeRecord(join(partial, 'backup.json'), record);
    await moveEntry(partial, folder);
  } catch (error) {
    // Only the unfinished copy this call made.
    await rm(partial, { recursive: true, force: true });
    throw error;
  }

  return { name, folder, piLeftOut: piLeftOut(place) };
};

// A backup the profile tool made before backups said who made them: its name has the rest.
const recordFromName = (name: string): BackupRecord => {
  const commit = name.slice(stamp(new Date(0)).length + 1);

  return {
    made: 'manual',
    at: (stampedAt(name) ?? new Date(0)).toISOString(),
    ...(commit ? { build: commit } : {}),
  };
};

const PARTIAL = '.partial';

/** Removes the unfinished copies a backup that crashed left; nothing else in the folder. */
export const removeUnfinished = async (home: string) => {
  const names = await readdir(backupsFolder(home)).catch((): string[] => []);

  for (const name of names) {
    const folder = join(backupsFolder(home), name);

    if (!name.endsWith(PARTIAL) || !BACKUP_NAME.test(name.slice(0, -PARTIAL.length))) continue;

    checkInside(home, folder);

    if (await isFolder(folder)) await rm(folder, { recursive: true });
  }
};

/** Each backup with who made it, from which build and when, oldest first. */
export const readBackups = async (home: string) =>
  (await backupNames(home)).map((name) => ({
    name,
    ...(readRecord(join(backupsFolder(home), name, 'backup.json'), BackupRecordSchema) ??
      recordFromName(name)),
  }));

/** The bytes a backup holds; cloned files share space, so the disk spends less. */
export const backupSize = async (home: string, name: string) =>
  sizeOf(await backupFolder(home, name));

export const deleteBackup = async (home: string, name: string) => {
  await rm(await backupFolder(home, name), { recursive: true });
};

const deleteOldest = async (home: string, names: string[], keep: number) => {
  const doomed = names.slice(0, Math.max(0, names.length - keep));

  for (const name of doomed) await deleteBackup(home, name);

  return doomed;
};

/** Deletes the automatic backups past the newest `keep`; the owner's own are never pruned. */
export const pruneAutomatic = async (home: string, keep: number) =>
  deleteOldest(
    home,
    (await readBackups(home)).filter((item) => item.made === 'update').map((item) => item.name),
    keep,
  );

/** Deletes every backup past the newest `keep`, of either kind. Replaced folders are kept. */
export const pruneAll = async (home: string, keep: number) => {
  const names = await backupNames(home);

  return { doomed: await deleteOldest(home, names, keep), total: names.length };
};
