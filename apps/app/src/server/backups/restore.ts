import { mkdir, rmdir } from 'node:fs/promises';
import { join } from 'node:path';

import { backupFolder, type BackupPlace, refuseDuringTrial } from './backups';
import { type BackupPart, backupParts, entriesOf } from './contents';
import {
  backupsFolder,
  checkInside,
  cloneCopy,
  exists,
  isFolder,
  makePrivateFolder,
  moveEntry,
  stamp,
} from './folders';

type Move = { from: string; to: string };

/** A part the backup holds, with its copies made beside where they go. */
type Staged = { part: BackupPart; staging: string; entries: string[] };

// What a restore put where, so a failure can move each back in reverse.
const journalled = async (journal: Move[], from: string, to: string) => {
  await moveEntry(from, to);
  journal.push({ from, to });
};

/** Copies a part's entries from the backup beside the live folder, as `<folder>.restoring`. */
const stage = async (place: BackupPlace, folder: string, part: BackupPart, aside: string) => {
  const staging = `${part.live}.restoring`;

  checkInside(place.home, staging);

  // One a restore that stopped half way left: kept with what this one replaces, never deleted.
  if (await exists(staging)) await moveEntry(staging, join(aside, 'unfinished', part.at));

  const entries = await entriesOf(join(folder, part.at), part);

  for (const entry of entries)
    await cloneCopy(place.home, place.platform, join(folder, part.at, entry), join(staging, entry));

  return { part, staging, entries };
};

// Every entry the part holds, here now or in the backup, goes aside, and the backup's goes in.
const swap = async ({ part, staging, entries }: Staged, aside: string, journal: Move[]) => {
  await mkdir(part.live, { recursive: true, mode: 0o700 });

  const current = await entriesOf(part.live, part);

  for (const entry of new Set([...current, ...entries]).values()) {
    if (current.includes(entry))
      await journalled(journal, join(part.live, entry), join(aside, part.at, entry));

    if (entries.includes(entry))
      await journalled(journal, join(staging, entry), join(part.live, entry));
  }

  await rmdir(staging).catch(() => {
    // Empty once every entry is in place; anything else stays for the owner to see.
  });
};

const rollBack = async (journal: Move[]) => {
  const stuck: string[] = [];

  for (const { from, to } of journal.toReversed())
    await moveEntry(to, from).catch(() => stuck.push(from));

  return stuck;
};

const keepStaged = async (staged: Staged[], aside: string) => {
  for (const { part, staging } of staged)
    if (await exists(staging))
      await moveEntry(staging, join(aside, 'unfinished', part.at)).catch(() => {
        // Left where it is, beside the folder it was for.
      });
};

/**
 * Puts a backup's entries in place, one at a time: what each replaces moves into
 * `replaced-<time>`, never deleted, and the backup stays as it was. Only the entries a backup
 * holds are swapped, so one without Pi's folder leaves Pi's files alone. A failure moves back
 * everything it had moved, so the folders are as they were.
 */
export const restoreFromBackup = async (place: BackupPlace, name: string) => {
  const folder = await backupFolder(place.home, name);

  await refuseDuringTrial(place.home);

  const parts: BackupPart[] = [];

  for (const part of backupParts(place))
    if (await isFolder(join(folder, part.at))) parts.push(part);

  if (!parts.length) throw new Error(`${name} holds nothing to restore.`);

  const aside = join(backupsFolder(place.home), `replaced-${stamp(place.now())}`);

  checkInside(place.home, aside);
  await makePrivateFolder(aside);

  const staged: Staged[] = [];
  const journal: Move[] = [];

  try {
    for (const part of parts) staged.push(await stage(place, folder, part, aside));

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

  return { replaced: aside, parts: parts.map((part) => part.at) };
};
