import { join } from 'node:path';

import { formatBytes } from '@visor/shared/bytes';
import { backupsFolder } from '@visor/shared/profile-folders.node';
import { PI_AGENT } from '@visor/shared/profile-layout';

import {
  backupFolder,
  backupSize,
  createBackup,
  pruneAll,
  readBackups,
  refuseDuringTrial,
} from '../../apps/app/src/server/backups/backups';
import { piLeftOutNote } from '../../apps/app/src/server/backups/contents';
import { piAgentFolder } from '../../apps/app/src/server/backups/place';
import { restoreFromBackup } from '../../apps/app/src/server/backups/restore';
import type { Profile } from './files';

// A practice run keeps Pi's folder inside the pretend home, wherever the real Pi keeps it.
const place = async (profile: Profile) => ({
  home: profile.home,
  agent: profile.practice ? join(profile.home, PI_AGENT) : await piAgentFolder(),
  platform: profile.platform,
  now: profile.now,
});

export const backup = async (profile: Profile) => {
  await refuseDuringTrial(profile.home);

  const where = await place(profile);
  const build = await profile.visor.build();
  const stopped = await profile.visor.stop();
  let made: Awaited<ReturnType<typeof createBackup>>;

  try {
    made = await createBackup(where, 'manual', build);
  } finally {
    await profile.visor.start(stopped);
  }

  profile.say(`== backed up to ${made.folder}`);

  if (made.piLeftOut) profile.say(`   ${piLeftOutNote(where)}`);

  return made.name;
};

export const listBackups = async (profile: Profile) => {
  const backups = await readBackups(profile.home);

  if (!backups.length) profile.say(`== no backups in ${backupsFolder(profile.home)}`);

  for (const { name, made, size } of backups)
    profile.say(
      `   ${name}  ${made}  ${formatBytes(size ?? (await backupSize(profile.home, name)))}`,
    );

  // Clones share their blocks, so the sizes add up to more than the disk spends on them.
  if (backups.length)
    profile.say('   Sizes are what each copy holds; cloned files share space on disk.');
};

/**
 * Puts a backup in place with Visor stopped. What it replaces is moved aside, never deleted, and
 * the backup stays as it was. Visor starts again only when every part is back.
 */
export const restoreBackup = async (profile: Profile, name: string) => {
  // Checked before Visor stops, so a wrong name or a trial changes nothing.
  await backupFolder(profile.home, name);
  await refuseDuringTrial(profile.home);

  const where = await place(profile);
  const stopped = await profile.visor.stop();
  let restored: Awaited<ReturnType<typeof restoreFromBackup>>;

  try {
    restored = await restoreFromBackup(where, name);
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} Visor was left stopped; start it again once you've looked.`,
      { cause: error },
    );
  }

  for (const part of restored.parts) profile.say(`   put back: ~/${part}`);

  await profile.visor.start(stopped);
  profile.say(`== restored ${name}. What it replaced is in ${restored.replaced}`);
};

/** Deletes all but the newest `keep` backups of either kind. Replaced folders are kept. */
export const prune = async (profile: Profile, keep: number) => {
  if (!Number.isInteger(keep) || keep < 1)
    throw new Error('Say how many to keep: prune --keep N, with N at least 1.');

  const { doomed, total } = await pruneAll(profile.home, keep);

  for (const name of doomed) profile.say(`   deleted ${name}`);

  profile.say(`== kept ${total - doomed.length} of ${total} backups.`);

  return doomed;
};
