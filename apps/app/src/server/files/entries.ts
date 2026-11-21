import { lstat, mkdir, rename } from 'node:fs/promises';
import { dirname, isAbsolute, normalize } from 'node:path';

import { contains } from './paths';

export type Platform = 'darwin' | 'linux';

export const hostPlatform = (): Platform => (process.platform === 'darwin' ? 'darwin' : 'linux');

export const checkPlainPath = (path: string) => {
  if (!isAbsolute(path) || normalize(path) !== path)
    throw new Error(`${path} isn't a plain absolute path.`);
};

/** Refuses anything but a plain absolute path inside `home`, never `home` itself. */
export const checkInside = (home: string, path: string) => {
  checkPlainPath(path);

  if (path === home || !contains(home, path))
    throw new Error(`${path} is outside ${home}; nothing was changed.`);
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

// Clones on APFS and on Linux file systems with reflinks, so a copy costs almost nothing until
// files change. Links are copied as links and modes are kept.
const cloneCommand = (platform: Platform, from: string, to: string) =>
  platform === 'darwin' ? ['/bin/cp', '-cpR', from, to] : ['cp', '--reflink=auto', '-a', from, to];

/** Copies `from` to `to`, both inside `home`, refusing to land on anything. */
export const cloneCopy = async (home: string, platform: Platform, from: string, to: string) => {
  checkInside(home, from);
  checkInside(home, to);

  if (await exists(to)) throw new Error(`${to} is in the way; nothing was changed for it.`);

  await mkdir(dirname(to), { recursive: true, mode: 0o700 });

  const child = Bun.spawn(cloneCommand(platform, from, to), {
    stdin: 'ignore',
    stdout: 'ignore',
    stderr: 'pipe',
  });

  const [stderr, exitCode] = await Promise.all([new Response(child.stderr).text(), child.exited]);

  if (exitCode !== 0) throw new Error(`Copying ${from} failed: ${stderr.trim()}`);
};
