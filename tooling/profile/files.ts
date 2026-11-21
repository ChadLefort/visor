import {
  checkInside,
  checkPlainPath,
  makePrivateFolder,
  moveEntry,
  type Platform,
} from '../../apps/app/src/server/files/entries';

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

// A practice run touches nothing outside its pretend home.
const guard = (profile: Profile, path: string) =>
  profile.practice ? checkInside(profile.home, path) : checkPlainPath(path);

/** A rename that refuses to land on anything and checks that it happened. */
export const move = async (profile: Profile, from: string, to: string) => {
  guard(profile, from);
  guard(profile, to);
  await moveEntry(from, to);
};

export const makePrivate = async (profile: Profile, path: string) => {
  guard(profile, path);
  await makePrivateFolder(path);
};
