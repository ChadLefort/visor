import { lstat, mkdir, readdir, rename } from 'node:fs/promises';
import { dirname, isAbsolute, join, normalize, relative } from 'node:path';

export type Platform = 'darwin' | 'linux';

/** Visor's profile and Pi's folders, as paths from home, as a backup holds them too. */
export const VISOR_PROFILE = '.config/visor';

export const PI_FOLDER = '.pi';

export const PI_AGENT = `${PI_FOLDER}/agent`;

export const backupsFolder = (home: string) => join(home, '.visor-backups');

/** Where a fresh-user trial sets things aside, and keeps what it made. */
export const freshFolder = (home: string) => join(home, '.visor-fresh-user');

/** The fresh-user trial set aside now, if there is one. */
export const currentStash = async (home: string) => {
  const names = await readdir(freshFolder(home)).catch((): string[] => []);
  const name = names.filter((entry) => entry.startsWith('stash-')).sort()[0];

  return name ? join(freshFolder(home), name) : undefined;
};

export const inside = (folder: string, path: string) => {
  const rest = relative(folder, path);

  return rest !== '' && !rest.startsWith('..') && !isAbsolute(rest);
};

/** Refuses anything but a plain absolute path inside `home`. */
export const checkInside = (home: string, path: string) => {
  if (!isAbsolute(path) || normalize(path) !== path)
    throw new Error(`${path} isn't a plain absolute path.`);

  if (!inside(home, path)) throw new Error(`${path} is outside ${home}; nothing was changed.`);
};

export const exists = async (path: string) => Boolean(await lstat(path).catch(() => undefined));

export const isFolder = async (path: string) =>
  Boolean((await lstat(path).catch(() => undefined))?.isDirectory());

/** A rename that refuses to land on anything and checks that it happened. */
export const moveEntry = async (from: string, to: string) => {
  if (!(await exists(from))) throw new Error(`Nothing at ${from} to move.`);

  if (await exists(to)) throw new Error(`${to} is in the way; nothing was changed for it.`);

  await mkdir(dirname(to), { recursive: true });
  await rename(from, to);

  if (!(await exists(to)) || (await exists(from)))
    throw new Error(`Moving ${from} to ${to} didn't happen cleanly.`);
};

/** A new folder only this user can read, refusing one that's already there. */
export const makePrivateFolder = async (path: string) => {
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });

  if (await exists(path)) throw new Error(`${path} is in the way; nothing was changed for it.`);

  await mkdir(path, { mode: 0o700 });
};

const two = (value: number) => String(value).padStart(2, '0');

/** `YYYYMMDD-HHMMSS` in local time. */
export const stamp = (date: Date) =>
  `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;

/** A copy that clones on APFS and Btrfs, so a backup costs almost nothing until files change. */
const copyCommand = (platform: Platform, from: string, to: string) =>
  platform === 'darwin' ? ['/bin/cp', '-cpR', from, to] : ['cp', '--reflink=auto', '-a', from, to];

/** Copies `from` to `to`, both inside `home`, keeping modes and links as they are. */
export const cloneCopy = async (home: string, platform: Platform, from: string, to: string) => {
  checkInside(home, from);
  checkInside(home, to);

  if (await exists(to)) throw new Error(`${to} is in the way; nothing was changed for it.`);

  await mkdir(dirname(to), { recursive: true, mode: 0o700 });

  const child = Bun.spawn(copyCommand(platform, from, to), {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  });

  const [stderr, exitCode] = await Promise.all([new Response(child.stderr).text(), child.exited]);

  if (exitCode !== 0) throw new Error(`Copying ${from} failed: ${stderr.trim()}`);
};
