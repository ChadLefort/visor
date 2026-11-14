import { lstat, realpath } from 'node:fs/promises';
import { join } from 'node:path';

import { DEFAULT_APPLICATIONS, MAC_APP } from '@visor/shared/desktop-runtime';

// launcher.c needs a native copy of the system PATH.
export const SYSTEM_PATH = '/usr/bin:/bin:/usr/sbin:/sbin';

export const defaultDesktopApp = (applications = DEFAULT_APPLICATIONS) =>
  join(applications, MAC_APP);

/** The Applications folder by its real path, refusing a link or anything but a folder. */
export const applicationsFolder = async (directory: string) => {
  const folder = await lstat(directory);

  if (!folder.isDirectory() || folder.isSymbolicLink()) {
    throw new Error('Unsafe Applications directory.');
  }

  return realpath(directory);
};
