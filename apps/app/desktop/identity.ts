import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { DEFAULT_APPLICATIONS, WEB_MAC_APP } from '@visor/shared/build/desktop-runtime';

// launcher.c needs a native copy of the system PATH.
export const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

export const defaultDesktopApp = (applications = DEFAULT_APPLICATIONS) =>
  join(applications, WEB_MAC_APP);

export const applicationsDirectory = async (directory: string) => {
  const stats = await lstat(directory);

  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    throw new Error('Unsafe Applications directory.');
  }

  return realpath(directory);
};
