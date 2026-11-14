import { Database } from 'bun:sqlite';
import { afterEach, expect, it } from 'bun:test';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openOwnedStore, type PinnedProfile, withPinnedProfile } from './owned-store';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-pinned-profile-'));

  roots.push(root);

  const database = join(root, 'profile.sqlite');
  const connection = new Database(database);

  connection.exec("CREATE TABLE legacy(value TEXT); INSERT INTO legacy VALUES('preserved')");
  connection.close(true);
  await chmod(database, 0o600);

  return { root, database };
};

// Whether the pin still vouches for the profile; it stops once ownership ends.
const stillHolds = (pin: PinnedProfile) =>
  pin.assertCurrent().then(
    () => true,
    () => false,
  );

it('retains the exact pin and one owner across callback and app initialization', async () => {
  const f = await fixture();
  let saved: PinnedProfile | undefined;

  const store = await openOwnedStore({
    database: f.database,
    beforeInitialize: async (profile) => {
      saved = profile;

      const readOnly = new Database(profile.path, { readonly: true });

      try {
        expect(
          readOnly
            .query("SELECT name FROM sqlite_master WHERE name='durable_drizzle_migrations'")
            .get(),
        ).toBeNull();
      } finally {
        readOnly.close(true);
      }

      await expect(openOwnedStore({ database: f.database })).rejects.toThrow();
      await expect(withPinnedProfile({ database: f.database }, async () => {})).rejects.toThrow();
      await profile.assertCurrent();
    },
  });

  try {
    if (!saved) throw new Error('Missing fixture pin');

    expect(await stillHolds(saved)).toBe(true);
    expect(store.connection.query('SELECT value FROM legacy').get()).toEqual({
      value: 'preserved',
    });
    expect(
      store.connection
        .query("SELECT name FROM sqlite_master WHERE name='durable_drizzle_migrations'")
        .get(),
    ).toEqual({ name: 'durable_drizzle_migrations' });
    await expect(openOwnedStore({ database: f.database })).rejects.toThrow();
  } finally {
    await store.close();
  }

  if (!saved) throw new Error('Missing fixture pin');

  await expect(saved.assertCurrent()).rejects.toThrow('ownership has ended');
});

type Fault = 'callback' | 'replacement' | 'sidecar' | 'cancel';

// What goes wrong just before the database would be opened.
const injectFault = async (fault: Fault, database: string, controller: AbortController) => {
  if (fault === 'callback') throw new Error('fixture callback failure');

  if (fault === 'replacement') {
    await rename(database, `${database}.original`);
    await writeFile(database, Buffer.from(await Bun.file(`${database}.original`).arrayBuffer()), {
      mode: 0o600,
    });
  }

  if (fault === 'sidecar') {
    await writeFile(`${database}-wal`, 'unsafe', { mode: 0o600 });
    await chmod(`${database}-wal`, 0o644);
  }

  if (fault === 'cancel') controller.abort();
};

// Whether migrations ever ran on the file, read without opening it for writing.
const migrated = (database: string) => {
  const readOnly = new Database(database, { readonly: true });

  try {
    return Boolean(
      readOnly
        .query("SELECT name FROM sqlite_master WHERE name='durable_drizzle_migrations'")
        .get(),
    );
  } finally {
    readOnly.close(true);
  }
};

for (const fault of ['callback', 'replacement', 'sidecar', 'cancel'] as const)
  it(`closes the pin without opening/migrating SQLite after ${fault}`, async () => {
    const f = await fixture();
    const controller = new AbortController();
    let saved: PinnedProfile | undefined;

    await expect(
      openOwnedStore({
        database: f.database,
        signal: controller.signal,
        beforeInitialize: async (profile) => {
          saved = profile;
          await injectFault(fault, f.database, controller);
        },
      }).then(async (store) => {
        await store.close();

        return store;
      }),
    ).rejects.toThrow();

    if (!saved) throw new Error('Missing fixture pin');

    const ended = saved;

    expect(await stillHolds(ended)).toBe(false);
    expect(existsSync(`${f.database}.lock`)).toBe(false);

    if (fault === 'sidecar') await rm(`${f.database}-wal`);

    expect(migrated(f.database)).toBe(false);

    const reopened = await openOwnedStore({ database: f.database });

    await reopened.close();
  });

it('refuses an expired pin and never initializes schema for standalone read-only work', async () => {
  const f = await fixture();
  let pin: PinnedProfile | undefined;

  await withPinnedProfile({ database: f.database }, async (profile) => {
    pin = profile;
  });

  if (!pin) throw new Error('Missing fixture pin');

  await expect(pin.assertCurrent()).rejects.toThrow('ownership has ended');

  const readOnly = new Database(f.database, { readonly: true });

  try {
    expect(
      readOnly
        .query("SELECT name FROM sqlite_master WHERE name='durable_drizzle_migrations'")
        .get(),
    ).toBeNull();
  } finally {
    readOnly.close(true);
  }
});
