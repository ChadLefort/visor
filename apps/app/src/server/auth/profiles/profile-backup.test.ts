import { Database } from 'bun:sqlite';
import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { existsSync, statSync } from 'node:fs';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openOwnedStore } from '~/server/database/owned-store';

import { backupPinnedProfile } from './profile-backup';

const roots: string[] = [];

afterEach(async () => {
  mock.restore();

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-backup-ownership-'));

  roots.push(root);

  const database = join(root, 'profile.sqlite');
  const source = new Database(database);

  source.exec("CREATE TABLE legacy(value TEXT); INSERT INTO legacy VALUES('preserved')");
  source.close(true);
  await chmod(database, 0o600);

  return { root, database, uid: process.getuid?.() ?? 0 };
};

it('copies the profile under its lock before any PRAGMA or app migration', async () => {
  const f = await fixture();
  let callbackDone = false;
  const pragmasBeforeBackup: string[] = [];
  const pragmasAfterBackup: string[] = [];
  const exec = Database.prototype.exec;

  spyOn(Database.prototype, 'exec').mockImplementation(function (this: Database, sql) {
    if (sql.includes('PRAGMA foreign_keys')) {
      (callbackDone ? pragmasAfterBackup : pragmasBeforeBackup).push(sql);
    }

    return exec.call(this, sql);
  });

  const archive = join(f.root, 'archive/before.sqlite');

  const store = await openOwnedStore({
    database: f.database,
    beforeInitialize: async (profile) => {
      const backup = await backupPinnedProfile({ profile, destination: archive, uid: f.uid });

      expect(backup.path.endsWith('/archive/before.sqlite')).toBe(true);
      expect(backup.bytes).toBeGreaterThan(0);
      await expect(openOwnedStore({ database: f.database })).rejects.toThrow();
      await profile.assertCurrent();

      const snapshot = new Database(archive, { readonly: true });

      try {
        expect(snapshot.query('SELECT value FROM legacy').get()).toEqual({ value: 'preserved' });
        expect(
          snapshot
            .query("SELECT name FROM sqlite_master WHERE name='durable_drizzle_migrations'")
            .get(),
        ).toBeNull();
      } finally {
        snapshot.close(true);
      }

      callbackDone = true;
    },
  });

  await store.close();
  expect(pragmasBeforeBackup).toEqual([]);
  expect(pragmasAfterBackup).not.toEqual([]);

  const reopened = await openOwnedStore({ database: f.database });

  await reopened.close();
});

it('a backup that fails part way leaves no copy and releases the profile', async () => {
  const f = await fixture();
  const archive = join(f.root, 'archive/failed.sqlite');

  await expect(
    openOwnedStore({
      database: f.database,
      beforeInitialize: async (profile) => {
        let checks = 0;

        // Ownership is lost once the copy is written, so the copy must not survive.
        const losing = {
          ...profile,
          assertCurrent: async () => {
            checks += 1;

            if (checks > 2) throw new Error('fixture ownership lost');
          },
        };

        await backupPinnedProfile({ profile: losing, destination: archive, uid: f.uid });
      },
    }),
  ).rejects.toThrow('fixture ownership lost');

  expect(existsSync(archive)).toBe(false);
  expect(existsSync(`${f.database}.lock`)).toBe(false);

  const reopened = await openOwnedStore({ database: f.database });

  await reopened.close();
});

it('never writes over a file already at the destination', async () => {
  const f = await fixture();
  const archive = join(f.root, 'existing.sqlite');

  await Bun.write(archive, 'kept');
  await chmod(archive, 0o600);
  await expect(
    openOwnedStore({
      database: f.database,
      beforeInitialize: async (profile) => {
        await backupPinnedProfile({ profile, destination: archive, uid: f.uid });
      },
    }),
  ).rejects.toThrow();
  expect(await Bun.file(archive).text()).toBe('kept');
});

// proper-lockfile refreshes the lock every 2 s and another process may take it once it's 10 s old,
// so a slow copy must leave the main thread free to keep refreshing it.
it('keeps refreshing the profile lock while a slow copy runs', async () => {
  const f = await fixture();
  const archive = join(f.root, 'archive/slow.sqlite');

  const store = await openOwnedStore({
    database: f.database,
    beforeInitialize: async (profile) => {
      const lock = `${profile.path}.lock`;
      const before = statSync(lock).mtimeMs;
      let ticks = 0;
      const timer = setInterval(() => (ticks += 1), 100);

      try {
        await backupPinnedProfile({ profile, destination: archive, uid: f.uid, holdMs: 2600 });
      } finally {
        clearInterval(timer);
      }

      expect(statSync(lock).mtimeMs).toBeGreaterThan(before);
      expect(ticks).toBeGreaterThan(10);
      await profile.assertCurrent();
    },
  });

  await store.close();
  expect(existsSync(archive)).toBe(true);
});
