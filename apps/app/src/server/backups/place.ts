import { resolve } from 'node:path';

import { sharedProfilePaths } from '../database/profile-paths';
import { piAgentDir } from '../runtime/home';

export const isSharedProfile = (profile: string, home: string) =>
  resolve(profile) === sharedProfilePaths(home).root;

export const piAgentDirectory = () => Promise.resolve(piAgentDir());
