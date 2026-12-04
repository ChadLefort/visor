import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { knownCommit } from '@visor/shared/build/build-version';
import { formatBytes } from '@visor/shared/bytes';
import { BACKUP_NAME, BackupRecordSchema } from '@visor/shared/profile/backups';
import type { BackupMade, BackupRecord } from '@visor/shared/profile/backups';
import { backupsDirectory, currentStash } from '@visor/shared/profile/profile-directories.node';
import {
  checkInside,
  cloneCopy,
  isDirectory,
  makePrivateDirectory,
  moveEntry,
} from '@visor/shared/profile/profile-files.node';
import type { Platform } from '@visor/shared/profile/profile-files.node';
import { stamp, stampedAt } from '@visor/shared/profile/profile-layout';

import { backupParts, entriesOf, piLeftOut, sizeOf } from './contents';
import type { BackupSources } from './contents';
import { readRecord, writeRecord } from './records';

export type BackupPlace = BackupSources & { platform: Platform; now: () => Date };

/** Backups and restores wait while a fresh-user trial has the real files set aside. */
export const refuseDuringTrial = async (home: string) => {
  if (await currentStash(home)) {
    throw new Error('A fresh-user trial is stashed. Run bun run profile fresh restore first.');
  }
};

export const backupNames = async (home: string) => {
  const names = (await readdir(backupsDirectory(home)).catch((): string[] => [])).filter((name) =>
    BACKUP_NAME.test(name),
  );

  const directories: string[] = [];

  for (const name of names.sort()) {
    if (await isDirectory(join(backupsDirectory(home), name))) directories.push(name);
  }

  return directories;
};

export const backupDirectory = async (home: string, name: string) => {
  const directory = join(backupsDirectory(home), name);

  if (!BACKUP_NAME.test(name) || !(await isDirectory(directory))) {
    throw new Error(`There is no backup named ${name}.`);
  }

  checkInside(home, directory);

  return directory;
};

const copyParts = async (place: BackupPlace, into: string) => {
  let copied = 0;

  for (const part of backupParts(place)) {
    for (const entry of await entriesOf(part.live, part)) {
      await cloneCopy(
        place.home,
        place.platform,
        join(part.live, entry),
        join(into, part.at, entry),
      );
      copied += 1;
    }
  }

  return copied;
};

export const createBackup = async (place: BackupPlace, made: BackupMade, build?: string) => {
  await refuseDuringTrial(place.home);

  const at = place.now();
  const name = [stamp(at), knownCommit(build)].filter(Boolean).join('-');
  const directory = join(backupsDirectory(place.home), name);
  const partial = `${directory}${PARTIAL}`;

  checkInside(place.home, partial);
  await makePrivateDirectory(partial);

  try {
    if (!(await copyParts(place, partial))) throw new Error('There is nothing to back up yet.');

    const record: BackupRecord = {
      made,
      at: at.toISOString(),
      ...(build ? { build } : {}),
      size: await sizeOf(partial),
    };

    await writeRecord(join(partial, 'backup.json'), record);
    await moveEntry(partial, directory);
  } catch (error) {
    await rm(partial, { recursive: true, force: true });
    throw error;
  }

  return { name, folder: directory, piLeftOut: piLeftOut(place) };
};

// oxlint-disable-next-line visor/comments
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

export const removeUnfinished = async (home: string) => {
  const names = await readdir(backupsDirectory(home)).catch((): string[] => []);

  for (const name of names) {
    const directory = join(backupsDirectory(home), name);

    if (!name.endsWith(PARTIAL) || !BACKUP_NAME.test(name.slice(0, -PARTIAL.length))) continue;

    checkInside(home, directory);

    if (await isDirectory(directory)) await rm(directory, { recursive: true });
  }
};

export const readBackups = async (home: string) =>
  (await backupNames(home)).map((name) => ({
    name,
    ...(readRecord(join(backupsDirectory(home), name, 'backup.json'), BackupRecordSchema) ??
      recordFromName(name)),
  }));

const formatBackupMade = (made: BackupMade) =>
  made === 'upgrade' ? 'before data upgrade (kept)' : made;

export const formatBackupLines = async (home: string) => {
  const backups = await readBackups(home);

  if (!backups.length) return [`== no backups in ${backupsDirectory(home)}`];

  const rows = await Promise.all(
    backups.map(
      async ({ name, made, size }) =>
        `   ${name}  ${formatBackupMade(made)}  ${formatBytes(size ?? (await backupSize(home, name)))}`,
    ),
  );

  return [...rows, '   Sizes are what each copy holds; cloned files share space on disk.'];
};

export const backupSize = async (home: string, name: string) =>
  sizeOf(await backupDirectory(home, name));

export const deleteBackup = async (home: string, name: string) => {
  await rm(await backupDirectory(home, name), { recursive: true });
};

const deleteOldest = async (home: string, names: string[], keep: number) => {
  const doomed = names.slice(0, Math.max(0, names.length - keep));

  for (const name of doomed) await deleteBackup(home, name);

  return doomed;
};

export const pruneAutomatic = async (home: string, keep: number) =>
  deleteOldest(
    home,
    (await readBackups(home)).filter((item) => item.made === 'update').map((item) => item.name),
    keep,
  );

export const pruneAll = async (home: string, keep: number) => {
  const backups = await readBackups(home);
  const prunable = backups.filter((item) => item.made !== 'upgrade').map((item) => item.name);

  return { doomed: await deleteOldest(home, prunable, keep), total: backups.length };
};
