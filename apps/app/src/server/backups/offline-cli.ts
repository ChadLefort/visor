import { hostPlatform } from '@visor/shared/profile/profile-files.node';
import type { Platform } from '@visor/shared/profile/profile-files.node';
import { BACKUPS_DIRECTORY, REPLACED } from '@visor/shared/profile/profile-layout';

import { withProfileLock } from '~/server/database/owned-store';
import { sharedProfilePaths } from '~/server/database/profile-paths';
import { clearStartupError } from '~/server/local-backend/startup-error';
import { homeDirectory } from '~/server/runtime/home';

import { backupDirectory, formatBackupLines, readBackups, refuseDuringTrial } from './backups';
import { piLeftOutNote } from './contents';
import { piAgentDirectory } from './place';
import { restoreFromBackup } from './restore';
import { clearAfterRestore } from './state';

const HELP = `Visor offline backups

Usage: visor durable backups
       visor durable restore <name>

  backups         List backups in ~/${BACKUPS_DIRECTORY} with their sizes.
  restore <name>  Restore a backup while the backend is stopped. What it
                  replaces is kept in ~/${BACKUPS_DIRECTORY}/${REPLACED}<time>.
`;

export class OfflineBackupCliError extends Error {}

export type OfflineBackupCliDependencies = {
  home?: string;
  platform?: Platform;
  agent?: () => Promise<string>;
  now?: () => Date;
  log?: (message: string) => void;
};

const isLockError = (error: unknown) =>
  error instanceof Error &&
  ('code' in error ? error.code === 'ELOCKED' : error.message.includes('Lock file is already'));

export const runOfflineBackupCli = async (
  args: string[],
  dependencies: OfflineBackupCliDependencies = {},
) => {
  const log = dependencies.log ?? console.log;

  if (args.includes('--help')) {
    log(HELP);

    return;
  }

  const [command, name, ...rest] = args;
  const home = dependencies.home ?? homeDirectory();

  if (command === 'backups' && name === undefined) {
    for (const line of await formatBackupLines(home)) log(line);

    return;
  }

  if (command !== 'restore' || !name || name.startsWith('-') || rest.length > 0) {
    throw new OfflineBackupCliError(
      'Expected backups or restore <name>. Use --help for accepted arguments.',
    );
  }

  try {
    await backupDirectory(home, name);
    await refuseDuringTrial(home);
  } catch (error) {
    throw new OfflineBackupCliError(error instanceof Error ? error.message : String(error), {
      cause: error,
    });
  }

  const paths = sharedProfilePaths(home);
  const restoredAt = (await readBackups(home)).find((item) => item.name === name)?.at;

  const place = {
    home,
    agent: await (dependencies.agent ?? piAgentDirectory)(),
    platform: dependencies.platform ?? hostPlatform(),
    now: dependencies.now ?? (() => new Date()),
  };

  let restored: Awaited<ReturnType<typeof restoreFromBackup>>;

  try {
    restored = await withProfileLock(paths.database, async () => {
      const done = await restoreFromBackup(place, name);

      await clearAfterRestore(home, restoredAt);
      await clearStartupError(paths.root).catch(() => {});

      return done;
    });
  } catch (error) {
    if (isLockError(error)) {
      throw new OfflineBackupCliError('Stop the Visor backend before restoring a backup.', {
        cause: error,
      });
    }

    throw new OfflineBackupCliError(error instanceof Error ? error.message : String(error), {
      cause: error,
    });
  }

  for (const part of restored.parts) log(`   put back: ~/${part}`);

  if (restored.piLeftOut) log(`   ${piLeftOutNote(place)}`);

  log(`== restored ${name}. What it replaced is in ${restored.replaced}`);
};
