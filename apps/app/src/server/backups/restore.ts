import { mkdir, rmdir } from 'node:fs/promises';
import { join } from 'node:path';

import { backupsDirectory } from '@visor/shared/profile/profile-directories.node';
import {
  checkInside,
  cloneCopy,
  exists,
  isDirectory,
  makePrivateDirectory,
  moveEntry,
} from '@visor/shared/profile/profile-files.node';
import { REPLACED, stamp } from '@visor/shared/profile/profile-layout';

import { backupDirectory, refuseDuringTrial } from './backups';
import type { BackupPlace } from './backups';
import { backupParts, copySize, entriesOf, piLeftOut } from './contents';
import type { BackupPart } from './contents';

type Move = { from: string; to: string };

type Mover = typeof moveEntry;

type Staged = { part: BackupPart; staging: string; entries: string[] };

type Journal = { moves: Move[]; move: Mover };

const journalled = async (journal: Journal, from: string, to: string) => {
  await journal.move(from, to);
  journal.moves.push({ from, to });
};

const stage = async (place: BackupPlace, directory: string, part: BackupPart, aside: string) => {
  const staging = `${part.live}.restoring`;

  checkInside(place.home, staging);

  // One a restore that stopped half way left: kept with what this one replaces, never deleted.
  if (await exists(staging)) await moveEntry(staging, join(aside, 'unfinished', part.at));

  const entries = await entriesOf(join(directory, part.at), part);

  for (const entry of entries) {
    await cloneCopy(
      place.home,
      place.platform,
      join(directory, part.at, entry),
      join(staging, entry),
    );
  }

  return { part, staging, entries };
};

const swap = async ({ part, staging, entries }: Staged, aside: string, journal: Journal) => {
  await mkdir(part.live, { recursive: true, mode: 0o700 });

  const current = await entriesOf(part.live, part);

  for (const entry of new Set([...current, ...entries]).values()) {
    if (current.includes(entry)) {
      await journalled(journal, join(part.live, entry), join(aside, part.at, entry));
    }

    if (entries.includes(entry)) {
      await journalled(journal, join(staging, entry), join(part.live, entry));
    }
  }

  await rmdir(staging).catch(() => {
    // Empty once every entry is in place; anything else stays for the owner to see.
  });
};

const rollBack = async ({ moves, move }: Journal) => {
  const stuck: string[] = [];

  for (const { from, to } of moves.toReversed()) await move(to, from).catch(() => stuck.push(from));

  return stuck;
};

const keepStaged = async (staged: Staged[], aside: string) => {
  for (const { part, staging } of staged) {
    if (await exists(staging)) {
      await moveEntry(staging, join(aside, 'unfinished', part.at)).catch(() => {
        // Left where it is, beside the folder it was for.
      });
    }
  }
};

const heldParts = async (place: BackupPlace, directory: string) => {
  const parts: BackupPart[] = [];

  for (const part of backupParts(place)) {
    if (await isDirectory(join(directory, part.at))) parts.push(part);
  }

  return parts;
};

export const restoreSize = async (place: BackupPlace, name: string) => {
  const directory = await backupDirectory(place.home, name);

  return copySize(await heldParts(place, directory), (part) => join(directory, part.at));
};

// oxlint-disable-next-line visor/comments
/**
 * Puts a backup's entries in place, one at a time: what each replaces moves into
 * `replaced-<time>`, never deleted, and the backup stays as it was. Only the entries a backup
 * holds are swapped, so one without Pi's directory leaves Pi's files alone. A failure moves back
 * everything it had moved, so the directories are as they were.
 */
export const restoreFromBackup = async (
  place: BackupPlace,
  name: string,
  move: Mover = moveEntry,
) => {
  const directory = await backupDirectory(place.home, name);

  await refuseDuringTrial(place.home);

  const parts = await heldParts(place, directory);

  if (!parts.length) throw new Error(`${name} holds nothing to restore.`);

  const aside = join(backupsDirectory(place.home), `${REPLACED}${stamp(place.now())}`);

  checkInside(place.home, aside);
  await makePrivateDirectory(aside);

  const staged: Staged[] = [];
  const journal: Journal = { moves: [], move };

  try {
    for (const part of parts) staged.push(await stage(place, directory, part, aside));

    for (const item of staged) await swap(item, aside, journal);
  } catch (error) {
    const stuck = await rollBack(journal);

    await keepStaged(staged, aside);

    const reason = error instanceof Error ? error.message : String(error);

    throw new Error(
      stuck.length
        ? `${reason} Some files couldn't be moved back; they are in ${aside}: ${stuck.join(', ')}`
        : `${reason} Everything was put back as it was.`,
      { cause: error },
    );
  }

  return { replaced: aside, parts: parts.map((part) => part.at), piLeftOut: piLeftOut(place) };
};
