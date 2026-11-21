import { join, relative, resolve } from 'node:path';

import { sharedProfilePaths } from '../database/profile-paths';

/** Visor's profile, as a path from home, as a backup keeps it too. */
export const VISOR_PROFILE = relative('/', sharedProfilePaths('/').root);

export const PI_FOLDER = '.pi';

/** Where a backup keeps Pi's agent folder, wherever Pi keeps it. */
export const PI_AGENT = `${PI_FOLDER}/agent`;

export const backupsFolder = (home: string) => join(home, '.visor-backups');

/** Whether `profile` is the one every Visor on this machine shares, the only one backed up. */
export const isSharedProfile = (profile: string, home: string) =>
  resolve(profile) === sharedProfilePaths(home).root;

/** Pi's agent folder as Pi finds it, honouring PI_CODING_AGENT_DIR. */
export const piAgentFolder = async () =>
  (await import('@earendil-works/pi-coding-agent')).getAgentDir();
