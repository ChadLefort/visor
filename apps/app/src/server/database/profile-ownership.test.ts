import { Database } from 'bun:sqlite';
import { afterEach, expect, it } from 'bun:test';
import { chmod, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openOwnedStore, withPinnedProfile } from './owned-store';
import type { PinnedProfile } from './owned-store';
import { profileHeld } from './profile-lock';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-pinned-profile-'));

  roots.push(root);

  const database = join(root, 'profile.sqlite');
  const connection = new Database(database);

  connection.run("CREATE TABLE legacy(value TEXT); INSERT INTO legacy VALUES('preserved')");
  connection.close(true);
  await chmod(database, 0o600);

  return { root, database };
};

const stillHolds = (pin: PinnedProfile) =>
  pin.assertCurrent().then(
    () => true,
    () => false,
  );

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

it('gives a pinned or open profile one owner, and migrates it only once it opens', async () => {
  const f = await fixture();

  const expectOwned = async () => {
    await expect(openOwnedStore({ database: f.database })).rejects.toThrow();
    await expect(withPinnedProfile({ database: f.database }, async () => {})).rejects.toThrow();
  };

  await withPinnedProfile({ database: f.database }, async (profile) => {
    await expectOwned();
    expect(await stillHolds(profile)).toBe(true);
  });
  expect(migrated(f.database)).toBe(false);

  const store = await openOwnedStore({ database: f.database });

  try {
    expect(store.connection.query('SELECT value FROM legacy').get()).toEqual({
      value: 'preserved',
    });
    await expectOwned();
  } finally {
    await store.close();
  }

  expect(migrated(f.database)).toBe(true);
});

type Fault = 'callback' | 'replacement' | 'sidecar';

const injectFault = async (fault: Fault, database: string) => {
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
};

for (const fault of ['callback', 'replacement', 'sidecar'] as const) {
  it(`ends the pin and its lock after ${fault}`, async () => {
    const f = await fixture();
    let saved: PinnedProfile | undefined;

    await expect(
      withPinnedProfile({ database: f.database }, async (profile) => {
        saved = profile;
        await injectFault(fault, f.database);
      }),
    ).rejects.toThrow();

    if (!saved) throw new Error('Missing fixture pin');

    const ended = saved;

    expect(await stillHolds(ended)).toBe(false);
    expect(await profileHeld(f.database)).toBe(false);

    if (fault === 'sidecar') await rm(`${f.database}-wal`);

    const reopened = await openOwnedStore({ database: f.database });

    await reopened.close();
  });
}

it('refuses an expired pin', async () => {
  const f = await fixture();
  let pin: PinnedProfile | undefined;

  await withPinnedProfile({ database: f.database }, async (profile) => {
    pin = profile;
  });

  if (!pin) throw new Error('Missing fixture pin');

  await expect(pin.assertCurrent()).rejects.toThrow('ownership has ended');
});
