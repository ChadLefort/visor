import type { BackupResult, BackupSettings, BackupsView } from '@visor/shared/backups';
import type { BackendStatus } from '@visor/shared/link';
import { currentStash } from '@visor/shared/profile-folders.node';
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

const SHOW_LAST_MS = 3 * 24 * 60 * 60 * 1000;

// How the last start's try went, while nothing newer has happened and it's from the last 3 days.
const lastWorthShowing = (last: BackupResult | undefined, backups: { at: string }[], now: Date) => {
  if (!last) return undefined;

  const at = Date.parse(last.at);
  const newer = backups.some((backup) => Date.parse(backup.at) > at);

  return newer || now.getTime() - at > SHOW_LAST_MS ? undefined : last;
};

// Newest first, with sizes. Backups from before backup.json held a size are measured once.
const backupLister = (home: string) => {
  const measured = new Map<string, number>();

  const sizeOf = async (name: string, recorded: number | undefined) => {
    if (recorded !== undefined) return recorded;

    const size = measured.get(name) ?? (await backupSize(home, name));

    measured.set(name, size);

    return size;
  };

  return async () =>
    Promise.all(
      (await readBackups(home))
        .toReversed()
        .map(async (backup) => ({ ...backup, size: await sizeOf(backup.name, backup.size) })),
    );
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

  const listed = backupLister(home);

  const view = async (): Promise<BackupsView> => {
    const running = build();
    const { error } = status();
    const backups = available() ? await listed() : [];

    // A restart that couldn't drain never comes, so its request mustn't run at a later one.
    if (error) await clearPending(home);

    const last = lastWorthShowing(readState(home).last, backups, now());

    return {
      ...readSettings(home),
      available: available(),
      backups,
      ...(last ? { last } : {}),
      ...(running ? { build: running } : {}),
      ...(error ? { error } : {}),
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
