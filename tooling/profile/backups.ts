import { join } from 'node:path';

import {
  backupDirectory,
  createBackup,
  formatBackupLines,
  pruneAll,
  readBackups,
  refuseDuringTrial,
} from '@visor/app/src/server/backups/backups';
import { piLeftOutNote } from '@visor/app/src/server/backups/contents';
import { piAgentDirectory } from '@visor/app/src/server/backups/place';
import { restoreFromBackup } from '@visor/app/src/server/backups/restore';
import { clearAfterRestore } from '@visor/app/src/server/backups/state';
import { sharedProfilePaths } from '@visor/app/src/server/database/profile-paths';
import { clearStartupError } from '@visor/app/src/server/local-backend/startup-error';
import { PI_AGENT } from '@visor/shared/profile/profile-layout';

import type { Profile } from './files';

const place = async (profile: Profile) => ({
  home: profile.home,
  agent: profile.practice ? join(profile.home, PI_AGENT) : await piAgentDirectory(),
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
  for (const line of await formatBackupLines(profile.home)) profile.say(line);
};

export const restoreBackup = async (profile: Profile, name: string) => {
  // Checked before Visor stops, so a wrong name or a trial changes nothing.
  await backupDirectory(profile.home, name);
  await refuseDuringTrial(profile.home);

  const restoredAt = (await readBackups(profile.home)).find((item) => item.name === name)?.at;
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

  await clearAfterRestore(profile.home, restoredAt);
  await clearStartupError(sharedProfilePaths(profile.home).root).catch(() => {});

  for (const part of restored.parts) profile.say(`   put back: ~/${part}`);

  await profile.visor.start(stopped);
  profile.say(`== restored ${name}. What it replaced is in ${restored.replaced}`);
};

export const prune = async (profile: Profile, keep: number) => {
  if (!Number.isInteger(keep) || keep < 1) {
    throw new Error('Say how many to keep: prune --keep N, with N at least 1.');
  }

  const { doomed, total } = await pruneAll(profile.home, keep);

  for (const name of doomed) profile.say(`   deleted ${name}`);

  profile.say(`== kept ${total - doomed.length} of ${total} backups.`);

  return doomed;
};
