import type { BackupSettings, BackupsView } from '@visor/shared/backups';
import type { BackendStatus } from '@visor/shared/link';
import { RequestError } from '@visor/shared/responses';

import type { BackendRestart } from '@/server/local-backend/restart';

import { backupFolder, backupSize, deleteBackup, readBackups } from './backups';
import { isSharedProfile } from './place';
import {
  clearPending,
  type Pending,
  readPending,
  readSettings,
  readState,
  writePending,
  writeSettings,
} from './state';
import { currentStash } from './trial';

type BackupServiceOptions = {
  /** The home the daemon backs up from, as it resolved it. */
  home: string;
  /** The profile this backend opened; only the one every Visor here shares is backed up. */
  profile: string;
  restart?: BackendRestart;
  /** Which build is running, once the daemon noted it. */
  build: () => string | undefined;
  now?: () => Date;
};

// A trial has the real files set aside, one request at a time, and only for the page's backend.
const refuseRestart = async (home: string, status: BackendStatus, bootId: string, now: Date) => {
  if (await currentStash(home))
    throw new RequestError(
      'invalid-request',
      'A fresh-user trial is set aside. Put it back with bun run profile fresh restore first.',
    );

  if (readPending(home, now) || status.restarting)
    throw new RequestError(
      'stale',
      'Visor is already restarting for a backup or restore. Wait for it to come back.',
    );

  if (bootId !== status.bootId)
    throw new RequestError('stale', 'This backend has changed. Refresh before trying again.');
};

/**
 * Settings, Backups. A backup or restore happens only while nothing has the profile open, so
 * asking for one leaves a note for the next start and restarts the backend to make it.
 */
export const createBackupService = ({
  home,
  profile,
  restart,
  build,
  now = () => new Date(),
}: BackupServiceOptions) => {
  const status = () => restart?.status() ?? { bootId: '', available: false, restarting: false };
  const available = () => isSharedProfile(profile, home) && status().available;

  const withSizes = async () =>
    Promise.all(
      (await readBackups(home))
        .toReversed()
        .map(async (backup) => ({ ...backup, size: await backupSize(home, backup.name) })),
    );

  const view = async (): Promise<BackupsView> => {
    const running = build();
    const { last } = readState(home);

    return {
      ...readSettings(home),
      available: available(),
      backups: available() ? await withSizes() : [],
      ...(last ? { last } : {}),
      ...(running ? { build: running } : {}),
      bootId: status().bootId,
      restarting: status().restarting,
    };
  };

  const checkAvailable = () => {
    if (!restart || !available())
      throw new RequestError('unavailable', 'Backups are unavailable on this backend.');
  };

  // The note goes first, so the start after the restart finds it; a refused restart takes it back.
  const restartFor = async (pending: Pending, bootId: string) => {
    checkAvailable();
    await refuseRestart(home, status(), bootId, now());
    await writePending(home, pending);

    try {
      restart?.request(bootId);
    } catch (error) {
      await clearPending(home);
      throw new RequestError(
        'unavailable',
        error instanceof Error ? error.message : 'Visor could not restart.',
      );
    }

    return view();
  };

  const found = async (name: string) => {
    await backupFolder(home, name).catch(() => {
      throw new RequestError('not-found', `There is no backup named ${name}.`);
    });
  };

  return {
    view,
    backUp: (bootId: string) => restartFor({ action: 'backup', at: now().toISOString() }, bootId),
    restore: async (name: string, bootId: string) => {
      checkAvailable();
      await found(name);

      return restartFor({ action: 'restore', name, at: now().toISOString() }, bootId);
    },
    remove: async (name: string) => {
      checkAvailable();
      await found(name);
      await deleteBackup(home, name);

      return view();
    },
    setSettings: async (settings: BackupSettings) => {
      checkAvailable();
      await writeSettings(home, settings);

      return view();
    },
  };
};

export type BackupService = ReturnType<typeof createBackupService>;
