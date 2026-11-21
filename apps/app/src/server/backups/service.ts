import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import type { BackupSettings, BackupsView } from '@visor/shared/backups';
import { RequestError } from '@visor/shared/responses';

import type { BackendRestart } from '@/server/local-backend/restart';

import { backupFolder, deleteBackup, readBackups } from './backups';
import { currentStash, VISOR_PROFILE } from './folders';
import {
  type Pending,
  pendingFile,
  readSettings,
  readState,
  writePending,
  writeSettings,
} from './state';

type BackupServiceOptions = {
  home: string;
  /** The profile this backend opened; backups cover only the one every Visor here shares. */
  profile: string;
  restart?: BackendRestart;
  /** Which build is running, once the daemon noted it. */
  build: () => string | undefined;
  now?: () => Date;
};

const UNAVAILABLE = 'Backups need the Visor app, or a backend started with backend:start.';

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
  const available = () => profile === join(home, VISOR_PROFILE) && status().available;

  const view = async (): Promise<BackupsView> => {
    const running = build();
    const { last } = readState(home);

    return {
      ...readSettings(home),
      available: available(),
      backups: available() ? (await readBackups(home)).toReversed() : [],
      ...(last ? { last } : {}),
      ...(running ? { build: running } : {}),
      bootId: status().bootId,
      restarting: status().restarting,
    };
  };

  const checkAvailable = () => {
    if (!restart || !available()) throw new RequestError('unavailable', UNAVAILABLE);
  };

  // The note goes first, so the start after the restart finds it; a refused restart takes it back.
  const restartFor = async (pending: Pending, bootId: string) => {
    checkAvailable();

    if (await currentStash(home))
      throw new RequestError(
        'invalid-request',
        'A fresh-user trial is set aside. Put it back with bun run profile fresh restore first.',
      );

    if (bootId !== status().bootId)
      throw new RequestError('stale', 'This backend has changed. Refresh before trying again.');

    await writePending(home, pending);

    try {
      restart?.request(bootId);
    } catch (error) {
      await rm(pendingFile(home), { force: true });
      throw new RequestError('unavailable', error instanceof Error ? error.message : UNAVAILABLE);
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
