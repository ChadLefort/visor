import { Database } from 'bun:sqlite';
import { lstatSync, rmdirSync } from 'node:fs';
import { chmod } from 'node:fs/promises';

import { errorCode, isMissing } from '@visor/shared/fs-errors';
import lockfile from 'proper-lockfile';

const PROFILE_LOCK = { realpath: false, stale: 10_000 } as const;

export const PROFILE_LOCK_STALE_MS = PROFILE_LOCK.stale;

const PROBE_WAIT_MS = 250;

const ownerFile = (database: string) => `${database}.owner.lock`;

export const isProfileLocked = (error: unknown) => errorCode(error) === 'ELOCKED';

const isBusy = (error: unknown) => errorCode(error)?.startsWith('SQLITE_BUSY') ?? false;

const lockIdentity = (database: string) => {
  try {
    const { dev, ino, birthtimeNs } = lstatSync(`${database}.lock`, { bigint: true });

    return birthtimeNs ? `${dev}:${ino}:${birthtimeNs}` : undefined;
  } catch (error) {
    if (isMissing(error)) return undefined;

    throw error;
  }
};

const readHolder = (owner: Database) => {
  const table = owner.query("SELECT 1 FROM sqlite_master WHERE name = 'holder'").get();

  return table
    ? owner.query<{ identity: string }, []>('SELECT identity FROM holder').get()?.identity
    : undefined;
};

const holdOwnerFile = async (database: string) => {
  const path = ownerFile(database);
  const owner = new Database(path, { create: true, strict: true });

  try {
    await chmod(path, 0o600);
    // oxlint-disable-next-line visor/comments -- SQLite in exclusive mode keeps its file lock between transactions, and the OS drops that lock when the process ends, however it ends
    owner.run(`PRAGMA busy_timeout = ${PROBE_WAIT_MS}; PRAGMA locking_mode = EXCLUSIVE;`);
    owner.run('BEGIN EXCLUSIVE; CREATE TABLE IF NOT EXISTS holder(identity TEXT NOT NULL); COMMIT');

    return owner;
  } catch (error) {
    owner.close(true);

    if (!isBusy(error)) throw error;

    throw Object.assign(new Error('Another Visor holds this profile.', { cause: error }), {
      code: 'ELOCKED',
    });
  }
};

const noteHolder = (owner: Database, identity: string | undefined) => {
  owner.transaction(() => {
    owner.run('DELETE FROM holder');

    if (identity) owner.query('INSERT INTO holder(identity) VALUES (?)').run(identity);
  })();
};

export const profileHeld = async (database: string) => {
  let owner: Database | undefined;

  try {
    owner = new Database(ownerFile(database), { create: false, readwrite: true, strict: true });

    const holder = readHolder(owner);

    if (holder && holder === lockIdentity(database)) return false;
  } catch (error) {
    if (isBusy(error)) return true;

    if (errorCode(error) !== 'SQLITE_CANTOPEN') throw error;
  } finally {
    owner?.close(true);
  }

  return lockfile.check(database, PROFILE_LOCK);
};

export const lockProfile = async (database: string, onCompromised: () => void) => {
  const owner = await holdOwnerFile(database);

  try {
    const left = readHolder(owner);

    if (left && left === lockIdentity(database)) rmdirSync(`${database}.lock`);

    const release = await lockfile.lock(database, {
      ...PROFILE_LOCK,
      retries: 0,
      update: 2000,
      onCompromised,
    });

    noteHolder(owner, lockIdentity(database));

    return async () => {
      try {
        await release();
        noteHolder(owner, undefined);
      } finally {
        owner.close(true);
      }
    };
  } catch (error) {
    owner.close(true);
    throw error;
  }
};
