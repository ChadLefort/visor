import { Database } from 'bun:sqlite';
import { chmod } from 'node:fs/promises';

import { errorCode } from '@visor/shared/fs-errors';

const PROBE_WAIT_MS = 250;

const ownerFile = (database: string) => `${database}.owner.lock`;

export const isProfileLocked = (error: unknown) => errorCode(error) === 'ELOCKED';

const isBusy = (error: unknown) => errorCode(error)?.startsWith('SQLITE_BUSY') ?? false;

export const lockProfile = async (database: string) => {
  const path = ownerFile(database);
  const owner = new Database(path, { create: true, strict: true });

  try {
    await chmod(path, 0o600);
    // oxlint-disable-next-line visor/comments -- SQLite in exclusive mode keeps its file lock between transactions, and the OS drops that lock when the process ends, however it ends
    owner.run(`PRAGMA busy_timeout = ${PROBE_WAIT_MS}; PRAGMA locking_mode = EXCLUSIVE;`);
    owner.run('BEGIN EXCLUSIVE; COMMIT');

    return () => owner.close(true);
  } catch (error) {
    owner.close(true);

    if (!isBusy(error)) throw error;

    throw Object.assign(new Error('Another Visor holds this profile.', { cause: error }), {
      code: 'ELOCKED',
    });
  }
};

export const profileHeld = async (database: string) => {
  let owner: Database | undefined;

  try {
    owner = new Database(ownerFile(database), { create: false, readwrite: true, strict: true });
    owner.query('SELECT 1 FROM sqlite_master').get();

    return false;
  } catch (error) {
    if (isBusy(error)) return true;

    if (errorCode(error) !== 'SQLITE_CANTOPEN') throw error;

    return false;
  } finally {
    owner?.close(true);
  }
};
