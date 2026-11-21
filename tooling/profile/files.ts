import { lstat, mkdir, rename } from 'node:fs/promises';
import { dirname, isAbsolute, normalize, relative } from 'node:path';

export type Platform = 'darwin' | 'linux';

/** What was running before the tool stopped Visor, so it starts only that again. */
export type Stopped = { app: boolean; service: boolean; backend: boolean };

export type VisorControl = {
  stop: () => Promise<Stopped>;
  start: (stopped: Stopped) => Promise<void>;
  /** The short commit of the build that runs, when it's known. */
  build: () => Promise<string | undefined>;
};

export type Profile = {
  home: string;
  platform: Platform;
  /** The PATH searched for `pi` when it's set aside. */
  path: string;
  /** A pretend home: nothing outside it is touched, and Visor isn't stopped. */
  practice: boolean;
  visor: VisorControl;
  now: () => Date;
  say: (line: string) => void;
};

export const PRACTICE_VISOR: VisorControl = {
  stop: async () => ({ app: false, service: false, backend: false }),
  start: async () => {},
  build: async () => undefined,
};

export const inside = (home: string, path: string) => {
  const rest = relative(home, path);

  return rest !== '' && !rest.startsWith('..') && !isAbsolute(rest);
};

/** Refuses a path the tool has no business touching: anything outside a pretend home. */
export const checkPath = (profile: Profile, path: string) => {
  if (!isAbsolute(path) || normalize(path) !== path)
    throw new Error(`${path} isn't a plain absolute path.`);

  if (profile.practice && !inside(profile.home, path))
    throw new Error(`${path} is outside the pretend home; a practice run touches nothing else.`);
};

export const exists = async (path: string) => Boolean(await lstat(path).catch(() => undefined));

/** A rename that refuses to land on anything and checks that it happened. */
export const move = async (profile: Profile, from: string, to: string) => {
  checkPath(profile, from);
  checkPath(profile, to);

  if (!(await exists(from))) throw new Error(`Nothing at ${from} to move.`);

  if (await exists(to)) throw new Error(`${to} is in the way; nothing was changed for it.`);

  await mkdir(dirname(to), { recursive: true });
  await rename(from, to);

  if (!(await exists(to)) || (await exists(from)))
    throw new Error(`Moving ${from} to ${to} didn't happen cleanly.`);
};

const two = (value: number) => String(value).padStart(2, '0');

/** `YYYYMMDD-HHMMSS` in local time. */
export const stamp = (date: Date) =>
  `${date.getFullYear()}${two(date.getMonth() + 1)}${two(date.getDate())}-${two(date.getHours())}${two(date.getMinutes())}${two(date.getSeconds())}`;

/** A folder of the tool's own, readable only by this account, made fresh. */
export const makePrivate = async (profile: Profile, path: string) => {
  checkPath(profile, path);
  await mkdir(dirname(path), { recursive: true, mode: 0o700 });

  if (await exists(path)) throw new Error(`${path} is in the way; nothing was changed for it.`);

  await mkdir(path, { mode: 0o700 });
};
