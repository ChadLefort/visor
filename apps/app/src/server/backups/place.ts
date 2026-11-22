import { resolve } from 'node:path';

import { sharedProfilePaths } from '../database/profile-paths';

/** Whether `profile` is the one every Visor on this machine shares, the only one backed up. */
export const isSharedProfile = (profile: string, home: string) =>
  resolve(profile) === sharedProfilePaths(home).root;

/** Pi's agent folder as Pi finds it, honouring PI_CODING_AGENT_DIR. */
export const piAgentFolder = async () =>
  (await import('@earendil-works/pi-coding-agent')).getAgentDir();
