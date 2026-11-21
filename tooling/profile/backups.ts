import { lstat, mkdir, readdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import {
  checkPath,
  exists,
  inside,
  makePrivate,
  move,
  type Platform,
  type Profile,
  stamp,
} from './files';
import { currentStash } from './fresh';
import { BACKUP_NAME, PI_AGENT, VISOR_PROFILE } from './layout';

/** What a backup holds, as paths from home. */
const BACKUP_PARTS = [VISOR_PROFILE, PI_AGENT];

export const backupsFolder = (home: string) => join(home, '.visor-backups');

/** A copy that clones on APFS and Btrfs, so a backup costs almost nothing until files change. */
const copyCommand = (platform: Platform, from: string, to: string) =>
  platform === 'darwin' ? ['/bin/cp', '-cpR', from, to] : ['cp', '--reflink=auto', '-a', from, to];

const copy = async (profile: Profile, from: string, to: string) => {
  checkPath(profile, from);
  checkPath(profile, to);

  if (await exists(to)) throw new Error(`${to} is in the way; nothing was changed for it.`);

  await mkdir(dirname(to), { recursive: true, mode: 0o700 });

  const { exitCode, stderr } = Bun.spawnSync(copyCommand(profile.platform, from, to), {
    stdout: 'ignore',
    stderr: 'pipe',
  });

  if (exitCode !== 0) throw new Error(`Copying ${from} failed: ${stderr.toString().trim()}`);
};

const refuseDuringTrial = async (profile: Profile) => {
  if (await currentStash(profile.home))
    throw new Error('A fresh-user trial is stashed. Run bun run profile fresh restore first.');
};

const presentParts = async (folder: string) => {
  const present: string[] = [];

  for (const part of BACKUP_PARTS) if (await exists(join(folder, part))) present.push(part);

  return present;
};

/** Copies the profile and Pi's agent folder into a new backup, with Visor stopped meanwhile. */
export const backup = async (profile: Profile) => {
  await refuseDuringTrial(profile);

  const parts = await presentParts(profile.home);

  if (!parts.length) throw new Error(`There is no ~/${VISOR_PROFILE} or ~/${PI_AGENT} to back up.`);

  const build = await profile.visor.build();
  const name = [stamp(profile.now()), build].filter(Boolean).join('-');
  const folder = join(backupsFolder(profile.home), name);
  const partial = `${folder}.partial`;
  const stopped = await profile.visor.stop();

  try {
    await makePrivate(profile, partial);

    for (const part of parts) await copy(profile, join(profile.home, part), join(partial, part));

    await move(profile, partial, folder);
  } finally {
    await profile.visor.start(stopped);
  }

  profile.say(`== backed up ${parts.map((part) => `~/${part}`).join(' and ')} to ${folder}`);

  return name;
};

const isFolder = async (path: string) => {
  const info = await lstat(path).catch(() => undefined);

  return Boolean(info?.isDirectory());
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

const size = async (path: string): Promise<number> => {
  const info = await lstat(path);

  if (!info.isDirectory()) return info.size;

  const entries = await readdir(path);
  const sizes = await Promise.all(entries.map((entry) => size(join(path, entry))));

  return info.size + sizes.reduce((total, next) => total + next, 0);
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
  const names = await backupNames(profile.home);

  if (!names.length) profile.say(`== no backups in ${backupsFolder(profile.home)}`);

  for (const name of names)
    profile.say(`   ${name}  ${formatSize(await size(join(backupsFolder(profile.home), name)))}`);

  // Clones share their blocks, so the sizes add up to more than the disk spends on them.
  if (names.length)
    profile.say('   Sizes are what each copy holds; cloned files share space on disk.');
};

const putInPlace = async (profile: Profile, staged: string[], replaced: string) => {
  for (const part of staged) {
    const current = join(profile.home, part);

    if (await exists(current)) await move(profile, current, join(replaced, part));

    await move(profile, `${current}.restoring`, current);
    profile.say(`   put back: ~/${part}`);
  }
};

/**
 * Puts a backup in place with Visor stopped. What it replaces is moved aside, never deleted, and
 * the backup stays as it was. Visor starts again only when every part is back.
 */
export const restoreBackup = async (profile: Profile, name: string) => {
  const folder = join(backupsFolder(profile.home), name);

  if (!BACKUP_NAME.test(name) || !(await isFolder(folder)))
    throw new Error(`There is no backup named ${name}.`);

  await refuseDuringTrial(profile);

  const parts = await presentParts(folder);

  if (!parts.length) throw new Error(`${name} holds nothing to restore.`);

  const stopped = await profile.visor.stop();
  const replaced = join(backupsFolder(profile.home), `replaced-${stamp(profile.now())}`);

  try {
    await makePrivate(profile, replaced);

    // Copied beside its place first, so a failed copy leaves the profile as it was.
    for (const part of parts)
      await copy(profile, join(folder, part), join(profile.home, `${part}.restoring`));

    await putInPlace(profile, parts, replaced);
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)} Visor was left stopped; remove ~/${VISOR_PROFILE}.restoring or ~/${PI_AGENT}.restoring if either is there before trying again.`,
      { cause: error },
    );
  }

  await profile.visor.start(stopped);
  profile.say(`== restored ${name}. What it replaced is in ${replaced}`);
};

/** Deletes all but the newest `keep` backups. Replaced folders are kept. */
export const prune = async (profile: Profile, keep: number) => {
  if (!Number.isInteger(keep) || keep < 1)
    throw new Error('Say how many to keep: prune --keep N, with N at least 1.');

  const names = await backupNames(profile.home);
  const doomed = names.slice(0, Math.max(0, names.length - keep));

  for (const name of doomed) {
    const folder = join(backupsFolder(profile.home), name);

    if (!inside(backupsFolder(profile.home), folder)) throw new Error(`${folder} isn't a backup.`);

    checkPath(profile, folder);
    await rm(folder, { recursive: true });
    profile.say(`   deleted ${name}`);
  }

  profile.say(`== kept ${names.length - doomed.length} of ${names.length} backups.`);

  return doomed;
};
