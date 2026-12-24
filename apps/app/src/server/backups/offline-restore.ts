import { withProfileLock } from '~/server/database/owned-store';
import { isProfileLocked } from '~/server/database/profile-lock';
import { sharedProfilePaths } from '~/server/database/profile-paths';
import { clearStartupError } from '~/server/local-backend/startup-error';

import { backupDirectory, readBackups, refuseDuringTrial } from './backups';
import type { BackupPlace } from './backups';
import { restoreFromBackup } from './restore';
import { clearAfterRestore } from './state';

export const restoreNamedBackup = async (place: BackupPlace, name: string) => {
  await backupDirectory(place.home, name);
  await refuseDuringTrial(place.home);

  const paths = sharedProfilePaths(place.home);
  const restoredAt = (await readBackups(place.home)).find((item) => item.name === name)?.at;

  try {
    return await withProfileLock(paths.database, async () => {
      const restored = await restoreFromBackup(place, name);

      await clearAfterRestore(place.home, restoredAt);
      await clearStartupError(paths.root).catch(() => {});

      return restored;
    });
  } catch (error) {
    if (isProfileLocked(error)) {
      throw new Error('Stop the Visor backend before restoring a backup.', { cause: error });
    }

    throw error;
  }
};
