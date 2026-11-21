import { isAbsolute, normalize } from 'node:path';

import {
  inside,
  makePrivateFolder,
  moveEntry,
  type Platform,
} from '../../apps/app/src/server/backups/folders';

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

/** Refuses a path the tool has no business touching: anything outside a pretend home. */
const checkPath = (profile: Profile, path: string) => {
  if (!isAbsolute(path) || normalize(path) !== path)
    throw new Error(`${path} isn't a plain absolute path.`);

  if (profile.practice && !inside(profile.home, path))
    throw new Error(`${path} is outside the pretend home; a practice run touches nothing else.`);
};

/** A rename that refuses to land on anything and checks that it happened. */
export const move = async (profile: Profile, from: string, to: string) => {
  checkPath(profile, from);
  checkPath(profile, to);
  await moveEntry(from, to);
};

export const makePrivate = async (profile: Profile, path: string) => {
  checkPath(profile, path);
  await makePrivateFolder(path);
};
