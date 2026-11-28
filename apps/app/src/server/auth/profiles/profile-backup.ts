import { Database } from 'bun:sqlite';
import { constants } from 'node:fs';
import { chmod, link, mkdtemp, open, rm, unlink } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { PinnedProfile } from '~/server/database/owned-store';
import { privateFilePath, privateStat, syncPrivateParent } from '~/server/files/private-files';

import type { BackupAnswer, BackupRequest } from './profile-backup.worker';

export type ProfileBackup = { path: string; bytes: number };

const verifyBackup = (path: string) => {
  const copy = new Database(path, { readonly: true, strict: true });

  try {
    if (copy.query<{ quick_check: string }, []>('PRAGMA quick_check').get()?.quick_check !== 'ok')
      throw new Error('The profile backup failed its integrity check.');
  } finally {
    copy.close(true);
  }
};

const syncFile = async (path: string) => {
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);

  try {
    await file.sync();
  } finally {
    await file.close();
  }
};

// SQLite's VACUUM INTO, from a read-only connection in a worker. A large profile takes a while to
// copy, and on the main thread that would hold up the lock's refresh until another Visor took the
// profile as abandoned.
const vacuumInWorker = (source: string, destination: string, signal: AbortSignal, holdMs: number) =>
  new Promise<void>((resolve, reject) => {
    const worker = new Worker(new URL('./profile-backup.worker.ts', import.meta.url).href);

    const finish = (error?: Error) => {
      signal.removeEventListener('abort', abort);
      void worker.terminate();

      if (error) reject(error);
      else resolve();
    };

    const abort = () =>
      finish(signal.reason instanceof Error ? signal.reason : new Error('Aborted.'));

    signal.addEventListener('abort', abort, { once: true });
    worker.onmessage = ({ data }: MessageEvent<BackupAnswer>) =>
      finish(data.ok ? undefined : new Error('The profile copy failed.', { cause: data.error }));
    worker.onerror = (event) =>
      finish(new Error('The profile copy failed.', { cause: event.message }));

    if (signal.aborted) abort();
    else worker.postMessage({ source, destination, holdMs } satisfies BackupRequest);
  });

// The copy goes into a new file in a private folder, and is checked before anything uses it.
const snapshot = async (profile: PinnedProfile, path: string, holdMs: number) => {
  await profile.assertCurrent();
  await vacuumInWorker(profile.path, path, profile.signal, holdMs);
  await chmod(path, 0o600);
  await profile.assertCurrent();
  verifyBackup(path);
  await syncFile(path);
};

/**
 * Copies the profile with `VACUUM INTO` while this process holds its lock, before anything changes
 * it. The copy is checked in a private folder, then linked into place, which never replaces a file
 * already at the destination.
 */
export const backupPinnedProfile = async (input: {
  profile: PinnedProfile;
  destination: string;
  uid: number;
  /** Holds the copy back this long, as a large profile would; only tests pass it. */
  holdMs?: number;
}): Promise<ProfileBackup> => {
  await input.profile.assertCurrent();

  const destination = await privateFilePath(input.destination, input.uid, true);
  const folder = await mkdtemp(join(dirname(destination), '.profile-backup-'));
  const copy = join(folder, 'profile.sqlite');
  let linked = false;

  try {
    await snapshot(input.profile, copy, input.holdMs ?? 0);
    await link(copy, destination);
    linked = true;
    await unlink(copy);
    await syncPrivateParent(destination);

    return { path: destination, bytes: (await privateStat(destination, 'file', input.uid)).size };
  } catch (error) {
    if (linked) await unlink(destination);

    throw error;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};
