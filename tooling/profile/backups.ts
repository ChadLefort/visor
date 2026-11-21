import {
  createBackup,
  pruneBackups,
  readBackups,
  refuseDuringTrial,
  restoreFromBackup,
} from '../../apps/app/src/server/backups/backups';
import { backupsFolder, PI_AGENT, VISOR_PROFILE } from '../../apps/app/src/server/backups/folders';
import type { Profile } from './files';

const place = (profile: Profile) => ({
  home: profile.home,
  platform: profile.platform,
  now: profile.now,
});

export const backup = async (profile: Profile) => {
  await refuseDuringTrial(profile.home);

  const build = await profile.visor.build();
  const stopped = await profile.visor.stop();
  let made: Awaited<ReturnType<typeof createBackup>>;

  try {
    made = await createBackup(place(profile), build);
  } finally {
    await profile.visor.start(stopped);
  }

  profile.say(
    `== backed up ${made.parts.map((part) => `~/${part}`).join(' and ')} to ${made.folder}`,
  );

  return made.name;
};

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];

const formatSize = (bytes: number) => {
  const power = Math.min(
    UNITS.length - 1,
    Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)),
  );

  return `${power ? (bytes / 1024 ** power).toFixed(1) : bytes} ${UNITS[power]}`;
};

export const listBackups = async (profile: Profile) => {
  const backups = await readBackups(profile.home);

  if (!backups.length) profile.say(`== no backups in ${backupsFolder(profile.home)}`);

  for (const { name, size } of backups) profile.say(`   ${name}  ${formatSize(size)}`);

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
  if (!(await readBackups(profile.home)).some((item) => item.name === name))
    throw new Error(`There is no backup named ${name}.`);

  await refuseDuringTrial(profile.home);

  const stopped = await profile.visor.stop();
  let restored: Awaited<ReturnType<typeof restoreFromBackup>>;

  try {
    restored = await restoreFromBackup(place(profile), name);
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} Visor was left stopped; remove ~/${VISOR_PROFILE}.restoring or ~/${PI_AGENT}.restoring if either is there before trying again.`,
      { cause: error },
    );
  }

  for (const part of restored.parts) profile.say(`   put back: ~/${part}`);

  await profile.visor.start(stopped);
  profile.say(`== restored ${name}. What it replaced is in ${restored.replaced}`);
};

/** Deletes all but the newest `keep` backups. Replaced folders are kept. */
export const prune = async (profile: Profile, keep: number) => {
  const { doomed, total } = await pruneBackups(profile.home, keep);

  for (const name of doomed) profile.say(`   deleted ${name}`);

  profile.say(`== kept ${total - doomed.length} of ${total} backups.`);

  return doomed;
};
