import { resolve } from 'node:path';

import { sharedProfilePaths } from '../database/profile-paths';

/** Whether `profile` is the one every Visor on this machine shares, the only one backed up. */
export const isSharedProfile = (profile: string, home: string) =>
  resolve(profile) === sharedProfilePaths(home).root;

export const piAgentDirectory = async () =>
  (await import('@earendil-works/pi-coding-agent')).getAgentDir();
