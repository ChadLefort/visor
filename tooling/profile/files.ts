import {
  checkInside,
  checkPlainPath,
  makePrivateDirectory,
  moveEntry,
} from '@visor/shared/profile/profile-files.node';
import type { Platform } from '@visor/shared/profile/profile-files.node';

export type Stopped = { app: boolean; service: boolean; backend: boolean };

export type VisorControl = {
  stop: () => Promise<Stopped>;
  start: (stopped: Stopped) => Promise<void>;
  build: () => Promise<string | undefined>;
};

export type Profile = {
  home: string;
  platform: Platform;
  path: string;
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

const guard = (profile: Profile, path: string) =>
  profile.practice ? checkInside(profile.home, path) : checkPlainPath(path);

export const move = async (profile: Profile, from: string, to: string) => {
  guard(profile, from);
  guard(profile, to);
  await moveEntry(from, to);
};

export const makePrivate = async (profile: Profile, path: string) => {
  guard(profile, path);
  await makePrivateDirectory(path);
};
