import { Database } from 'bun:sqlite';
import { constants } from 'node:fs';
import type { BigIntStats } from 'node:fs';
import { lstat, mkdir, open, realpath } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import { isMissing } from '@visor/shared/fs-errors';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import lockfile from 'proper-lockfile';

import { isPrivate } from '~/server/files/private-files';
import type { PrivateKind } from '~/server/files/private-files';
import { timeStartup } from '~/server/runtime/startup-timing';

import { DatabaseAccess } from './access';
import { migrateDatabase } from './migrate';
import * as schema from './schema';
import { createSqliteFacade } from './sqlite-facade';
import { inspectDatabaseFormat, NewerStorageError, UpgradeRequiredError } from './storage-format';

const assertPrivate = async (path: string, kind: PrivateKind) => {
  const stat = await lstat(path, { bigint: true });

  if (!isPrivate(stat, kind, process.getuid?.() ?? Number(stat.uid))) {
    throw new Error(
      'Application storage must be private, singly linked, owned by this user, and not symlinked.',
    );
  }

  return stat;
};

const assertPrivateSidecars = async (database: string) => {
  for (const suffix of ['-wal', '-shm', '-journal']) {
    try {
      await assertPrivate(`${database}${suffix}`, 'file');
    } catch (error) {
      if (!isMissing(error)) throw error;
    }
  }
};

export type PinnedProfile = Readonly<{
  path: string;
  signal: AbortSignal;
  assertCurrent: () => Promise<void>;
}>;

type ProfileOwnershipOptions = {
  database: string;
  create?: boolean;
  signal?: AbortSignal;
  onCompromised?: () => void;
};

type ProfileState = { published: boolean; active: boolean };

type ProfileFile = Awaited<ReturnType<typeof open>>;

const canonicalProfilePath = async (input: ProfileOwnershipOptions) => {
  let path = resolve(input.database);
  const root = dirname(path);

  if (input.create) await mkdir(root, { recursive: true, mode: 0o700 });

  try {
    await assertPrivate(root, 'directory');
    path = join(await realpath(root), basename(path));
  } catch {
    throw new Error(
      'Private canonical application profile is missing or unsafe. Run local owner setup before starting Visor.',
    );
  }

  return path;
};

const PROFILE_LOCK = { realpath: false, stale: 10_000 } as const;

export const PROFILE_LOCK_STALE_MS = PROFILE_LOCK.stale;

export const profileHeld = (database: string) => lockfile.check(database, PROFILE_LOCK);

export const isProfileLocked = (error: unknown) =>
  error instanceof Error && 'code' in error && error.code === 'ELOCKED';

const lockProfile = (
  path: string,
  input: ProfileOwnershipOptions,
  compromised: AbortController,
  state: ProfileState,
) =>
  lockfile.lock(path, {
    ...PROFILE_LOCK,
    retries: 0,
    update: 2000,
    onCompromised: () => {
      compromised.abort(new Error('Exclusive application storage ownership was lost.'));

      if (input.onCompromised) input.onCompromised();
      else if (state.published) {
        throw new Error('Exclusive application storage ownership was lost.');
      }
    },
  });

const createProfileFile = async (path: string) => {
  try {
    const created = await open(
      path,
      constants.O_CREAT | constants.O_EXCL | constants.O_RDWR,
      0o600,
    );

    await created.close();
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'EEXIST')) throw error;
  }
};

const profileGuard =
  (
    path: string,
    descriptor: ProfileFile,
    held: BigIntStats,
    signal: AbortSignal,
    state: ProfileState,
  ) =>
  async () => {
    if (!state.active) throw new Error('Private profile ownership has ended.');

    signal.throwIfAborted();
    await assertPrivate(dirname(path), 'directory');

    const current = await assertPrivate(path, 'file');
    const pinned = await descriptor.stat({ bigint: true });

    if (
      current.dev !== held.dev ||
      current.ino !== held.ino ||
      pinned.dev !== held.dev ||
      pinned.ino !== held.ino ||
      pinned.nlink !== 1n ||
      pinned.uid !== held.uid ||
      (pinned.mode & 0o077n) !== 0n ||
      (await realpath(path)) !== path
    ) {
      throw new Error('Profile identity changed.');
    }

    await assertPrivateSidecars(path);
    signal.throwIfAborted();
  };

const profileOwnership = (
  profile: PinnedProfile,
  descriptor: ProfileFile,
  signal: AbortSignal,
  state: ProfileState,
  release: () => Promise<void>,
) => ({
  profile,
  publish: () => {
    signal.throwIfAborted();
    state.published = true;
  },
  close: async () => {
    state.active = false;

    try {
      await descriptor.close();
    } finally {
      await release();
    }
  },
});

const acquireProfile = async (input: ProfileOwnershipOptions) => {
  input.signal?.throwIfAborted();

  const path = await canonicalProfilePath(input);
  const compromised = new AbortController();

  const signal = input.signal
    ? AbortSignal.any([input.signal, compromised.signal])
    : compromised.signal;

  const state: ProfileState = { published: false, active: true };
  const release = await lockProfile(path, input, compromised, state);
  let file: ProfileFile | undefined;

  try {
    signal.throwIfAborted();

    if (input.create) await createProfileFile(path);

    const before = await assertPrivate(path, 'file');

    await assertPrivateSidecars(path);
    file = await open(path, constants.O_RDWR | constants.O_NOFOLLOW);

    const descriptor = file;
    const held = await descriptor.stat({ bigint: true });

    if (held.dev !== before.dev || held.ino !== before.ino || held.nlink !== 1n) {
      throw new Error('Profile identity changed.');
    }

    const guard = profileGuard(path, descriptor, held, signal, state);

    const profile: PinnedProfile = Object.freeze({ path, signal, assertCurrent: guard });

    await guard();

    return profileOwnership(profile, descriptor, signal, state, release);
  } catch (error) {
    try {
      await file?.close();
    } finally {
      await release();
    }

    throw error;
  }
};

// The callback must await every consumer of the pin, including child exit and stdio.
export const withPinnedProfile = async <T>(
  input: ProfileOwnershipOptions,
  work: (profile: PinnedProfile) => Promise<T>,
): Promise<T> => {
  const ownership = await acquireProfile(input);

  try {
    const result = await work(ownership.profile);

    await ownership.profile.assertCurrent();

    return result;
  } finally {
    await ownership.close();
  }
};

export const withProfileLock = async <T>(
  database: string,
  work: (path: string) => Promise<T>,
  options: { signal?: AbortSignal; onCompromised?: () => void } = {},
): Promise<T> => {
  options.signal?.throwIfAborted();

  const path = await canonicalProfilePath({ database, create: true });
  const compromised = new AbortController();

  const signal = options.signal
    ? AbortSignal.any([options.signal, compromised.signal])
    : compromised.signal;

  const state: ProfileState = { published: false, active: true };
  const release = await lockProfile(path, { database, ...options }, compromised, state);

  try {
    signal.throwIfAborted();

    const result = await work(path);

    signal.throwIfAborted();

    return result;
  } finally {
    state.active = false;
    await release();
  }
};

export const openOwnedStore = async (
  input: ProfileOwnershipOptions & {
    beforeInitialize?: (profile: PinnedProfile) => Promise<void>;
    allowUpgrade?: boolean;
  },
) => {
  const ownership = await acquireProfile(input);
  const { profile } = ownership;
  let connection: Database | undefined;

  try {
    await input.beforeInitialize?.(profile);
    await profile.assertCurrent();
    connection = new Database(profile.path, { create: false, strict: true });
    await profile.assertCurrent();
    connection.run('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 0;');

    const db = drizzle(connection, { schema });
    const format = inspectDatabaseFormat(connection);

    if (format.status === 'newer') {
      throw new NewerStorageError();
    }

    if (format.status === 'upgrade' && format.pendingMigrations > 0 && !input.allowUpgrade) {
      throw new UpgradeRequiredError();
    }

    timeStartup('migrations', () => migrateDatabase(db));
    await profile.assertCurrent();

    const sqlite = connection;
    const access = new DatabaseAccess();
    let closing: Promise<void> | undefined;

    ownership.publish();

    return {
      path: profile.path,
      assertOwner: () => profile.assertCurrent(),
      db,
      connection: sqlite,
      access,
      openStorage: async () => {
        const current = inspectDatabaseFormat(sqlite);

        if (current.status === 'newer') throw new NewerStorageError();

        if (current.status === 'upgrade' && current.piUpgrade && !input.allowUpgrade) {
          throw new UpgradeRequiredError();
        }

        return SqliteStorage.open(createSqliteFacade(sqlite, access));
      },
      close: () =>
        (closing ??= (async () => {
          await access.close(() => sqlite.close(true));
          await ownership.close();
        })()),
    };
  } catch (error) {
    connection?.close(true);
    await ownership.close();
    throw error;
  }
};

export type OwnedStore = Awaited<ReturnType<typeof openOwnedStore>>;
