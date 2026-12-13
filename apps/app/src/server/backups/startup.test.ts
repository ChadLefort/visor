import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { chmod, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { CURRENT_SQLITE_SCHEMA_VERSION } from '@earendil-works/pi-durable/storage/sqlite';
import { backupsDirectory } from '@visor/shared/profile/profile-directories.node';
import { exists } from '@visor/shared/profile/profile-files.node';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import lockfile from 'proper-lockfile';

import { embeddedMigrations, migrateDatabase } from '~/server/database/migrate';
import * as schema from '~/server/database/schema';

import { backupNames, createBackup, deleteBackup, readBackups } from './backups';
import { pretendPlace, put, read, temporaryHome } from './backups.fixture';
import {
  backUpAtStart,
  ensureUpgradeBackupTracked,
  newestCompatibleUpgradeBackup,
} from './startup';
import type { StartupBackups } from './startup';
import {
  clearPinnedUpgrade,
  readPending,
  readState,
  writePending,
  writeSettings,
  writeState,
} from './state';

const GB = 1024 ** 3;

const starting = (home: string, overrides: Partial<StartupBackups> = {}): StartupBackups => {
  const place = pretendPlace(home);

  return {
    home,
    platform: place.platform,
    now: place.now,
    agent: async () => place.agent,
    build: '0.2.0 (bbbbbbb)',
    freeBytes: async () => 1024 * GB,
    sleep: async () => {},
    ...overrides,
  };
};

const minutesFrom = (minutes: number) =>
  new Date(new Date(2026, 10, 20, 9, 0, 0).getTime() + minutes * 60_000).toISOString();

const pendingPath = (home: string) => join(backupsDirectory(home), 'pending.json');

const withProfile = (home: string, text = '{}') =>
  put(join(home, '.config/visor/config.json'), text);

const withDatabase = async (home: string, piVersion: number, drizzleCount?: number) => {
  const path = join(home, '.config/visor/state.sqlite');

  await mkdir(dirname(path), { recursive: true });

  const db = new Database(path, { strict: true });

  db.run(
    'CREATE TABLE IF NOT EXISTS durable_schema (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL) STRICT',
  );
  db.run(
    'INSERT INTO durable_schema (singleton, version) VALUES (1, ?) ON CONFLICT(singleton) DO UPDATE SET version = excluded.version',
    [piVersion],
  );

  const migrations = embeddedMigrations();

  migrateDatabase(
    drizzle(db, { schema }),
    drizzleCount === undefined ? migrations : migrations.slice(0, drizzleCount),
  );
  db.close(true);
};

test('a backup asked for is made once: the request is gone before it runs', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingPath(home.path))).toBe(false);
  expect(await readBackups(home.path)).toMatchObject([
    { made: 'manual', build: '0.2.0 (bbbbbbb)' },
  ]);
  expect(readState(home.path)).toMatchObject({
    build: '0.2.0 (bbbbbbb)',
    last: { outcome: 'done' },
  });
});

test('a requested backup stands in for the one before an update', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path));

  expect((await readBackups(home.path)).map(({ made }) => made)).toEqual(['manual']);
  expect(readState(home.path).build).toBe('0.2.0 (bbbbbbb)');
});

test('a failed restore is recorded once; old and future-dated requests are dropped', async () => {
  await using home = await temporaryHome();

  await writePending(home.path, {
    action: 'restore',
    name: '20261101-080000',
    at: minutesFrom(-2),
  });
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingPath(home.path))).toBe(false);
  expect(readState(home.path).last).toMatchObject({
    action: 'restore',
    outcome: 'failed',
    message: expect.stringContaining('no backup named'),
  });

  await withProfile(home.path);

  for (const at of [minutesFrom(-11), minutesFrom(1)]) {
    await writePending(home.path, { action: 'backup', at });
    await backUpAtStart(starting(home.path));

    expect(await exists(pendingPath(home.path))).toBe(false);
  }

  expect(await backupNames(home.path)).toEqual([]);
});

test('a profile let go within the wait is restored', async () => {
  await using home = await temporaryHome();

  const config = join(home.path, '.config/visor/config.json');

  await withProfile(home.path, 'then');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');

  await withProfile(home.path, 'now');
  await writePending(home.path, { action: 'restore', name, at: minutesFrom(-1) });

  const release = await lockfile.lock(join(home.path, '.config/visor/state.sqlite'), {
    realpath: false,
  });

  let waits = 0;

  await backUpAtStart(
    starting(home.path, {
      sleep: async () => {
        if (++waits === 2) await release();
      },
    }),
  );

  expect(waits).toBe(2);
  expect(await read(config)).toBe('then');
  expect(readState(home.path).last).toMatchObject({ action: 'restore', outcome: 'done' });
});

test('a profile still held after the wait puts the request back for the next start', async () => {
  await using home = await temporaryHome();

  const database = join(home.path, '.config/visor/state.sqlite');

  await put(database, 'then');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');
  const request = { action: 'restore', name, at: minutesFrom(-1) } as const;

  await put(database, 'now');
  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });
  await writePending(home.path, request);

  // The store's own lock, as a live backend holds it, read through the real check.
  const release = await lockfile.lock(database, { realpath: false });

  try {
    await backUpAtStart(starting(home.path));
  } finally {
    await release();
  }

  expect(await read(database)).toBe('now');
  expect(readPending(home.path, new Date(2026, 10, 20, 9, 0))).toEqual(request);
  // The build waits too, so the backup before this update is tried again.
  expect(readState(home.path)).toMatchObject({
    build: '0.1.0 (aaaaaaa)',
    last: { action: 'restore', outcome: 'skipped' },
  });
});

test('a new known build backs up first and keeps only the newest automatic backups', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writeSettings(home.path, { beforeUpdates: true, keep: 1 });

  const manual = await createBackup(pretendPlace(home.path), 'manual');

  for (const [last, build] of [
    [undefined, '0.1.0 (aaaaaaa)'],
    ['0.1.0 (aaaaaaa)', '0.1.0 (aaaaaaa)'],
    ['from source', '0.1.0 (aaaaaaa)'],
    ['0.1.0 (aaaaaaa)', 'unrecorded'],
    // The same commit, described another way, is the same build.
    ['0.1.0 (aaaaaaa)', 'aaaaaaa'],
  ]) {
    await writeState(home.path, last ? { build: last } : {});
    await backUpAtStart(starting(home.path, { build }));
  }

  expect(await backupNames(home.path)).toEqual([manual.name]);

  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });

  let minute = 0;

  // A checkout's bare commit counts as a build too.
  for (const build of ['0.2.0 (bbbbbbb)', 'ccccccccc']) {
    minute += 1;
    await backUpAtStart(
      starting(home.path, { build, now: () => new Date(2026, 10, 20, 9, minute, 0) }),
    );
  }

  expect((await readBackups(home.path)).map(({ made, build }) => [made, build])).toEqual([
    ['manual', undefined],
    ['update', 'ccccccccc'],
  ]);
  expect(readState(home.path).build).toBe('ccccccccc');
});

test('with backups before updates off, a new build is only recorded', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });
  await writeSettings(home.path, { beforeUpdates: false, keep: 3 });
  await backUpAtStart(starting(home.path));

  expect(await backupNames(home.path)).toEqual([]);
  expect(readState(home.path)).toEqual({ build: '0.2.0 (bbbbbbb)' });
});

test('a Mac skips a backup under 1 GB free, whatever it would copy', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path, { platform: 'darwin', freeBytes: async () => GB - 1 }));

  expect(await backupNames(home.path)).toEqual([]);
  expect(readState(home.path).last).toMatchObject({
    outcome: 'skipped',
    message: 'Under 1 GB of disk is free.',
  });
});

test('Linux skips a backup that would leave under 2 GB, measured on the backups volume', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path, 'x'.repeat(1000));

  const measured: string[] = [];

  const start = (free: number) =>
    starting(home.path, {
      platform: 'linux',
      freeBytes: async (directory) => {
        measured.push(directory);

        return free;
      },
    });

  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(start(2 * GB + 999));

  expect(readState(home.path).last).toMatchObject({ outcome: 'skipped' });
  expect(measured).toEqual([backupsDirectory(home.path)]);

  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(start(2 * GB + 1000));

  // Past the gate; the copy itself is GNU cp's, which a Mac running this test doesn't have.
  expect(readState(home.path).last?.outcome).not.toBe('skipped');
});

test('a Pi directory outside home is left out, and the result says so', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path, { agent: async () => '/elsewhere/agent' }));

  expect(readState(home.path).last).toMatchObject({
    outcome: 'done',
    message: expect.stringContaining("Pi's directory, /elsewhere/agent, is outside your home"),
  });
});

test('damaged backup files are ignored rather than stopping the start', async () => {
  await using home = await temporaryHome();

  await put(join(backupsDirectory(home.path), 'state.json'), 'not json');
  await writeFile(pendingPath(home.path), '{"action":"restore","name":"../../etc","at":"now"}');
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingPath(home.path))).toBe(false);
  expect(readState(home.path)).toEqual({ build: '0.2.0 (bbbbbbb)' });
});

test('a pending Pi Durable upgrade backs up as upgrade even with beforeUpdates off and stays unpruned', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION - 1);
  await writeSettings(home.path, { beforeUpdates: false, keep: 1 });
  await backUpAtStart(starting(home.path, { build: '0.1.0 (aaaaaaa)' }));

  expect(await readBackups(home.path)).toMatchObject([
    { made: 'upgrade', build: '0.1.0 (aaaaaaa)' },
  ]);
  expect(readState(home.path).missedUpgradeBackup).toBeUndefined();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION);
  await writeSettings(home.path, { beforeUpdates: true, keep: 1 });

  let minute = 0;

  for (const build of ['0.2.0 (bbbbbbb)', '0.3.0 (ccccccc)']) {
    minute += 1;
    await backUpAtStart(
      starting(home.path, { build, now: () => new Date(2026, 10, 20, 9, minute, 0) }),
    );
  }

  expect((await readBackups(home.path)).map(({ made, build }) => [made, build])).toEqual([
    ['upgrade', '0.1.0 (aaaaaaa)'],
    ['update', '0.3.0 (ccccccc)'],
  ]);
});

test('a pending Drizzle migration forces a single upgrade backup even when a manual backup was requested', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION, 1);
  await writeSettings(home.path, { beforeUpdates: false, keep: 3 });
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path));

  expect((await readBackups(home.path)).map(({ made }) => made)).toEqual(['upgrade']);
});

test('a skipped or failed pre-upgrade backup persists its warning across later restarts and backups', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION - 1);
  await writeSettings(home.path, { beforeUpdates: false, keep: 3 });
  await backUpAtStart(starting(home.path, { platform: 'darwin', freeBytes: async () => GB - 1 }));

  const firstMissed = readState(home.path).missedUpgradeBackup;

  expect(firstMissed).toMatchObject({
    action: 'backup',
    outcome: 'skipped',
    message: 'Under 1 GB of disk is free.',
  });

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION);
  await writeSettings(home.path, { beforeUpdates: true, keep: 3 });
  await backUpAtStart(
    starting(home.path, {
      build: '0.3.0 (ccccccc)',
      now: () => new Date(2026, 10, 25, 9, 0, 0),
    }),
  );
  expect(readState(home.path).missedUpgradeBackup).toEqual(firstMissed);

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION - 1);
  await backUpAtStart(
    starting(home.path, {
      build: '0.4.0 (ddddddd)',
      now: () => new Date(2026, 10, 26, 9, 0, 0),
      agent: async () => {
        throw new Error('agent lookup failed');
      },
    }),
  );
  expect(readState(home.path).missedUpgradeBackup).toMatchObject({
    outcome: 'failed',
    message: 'agent lookup failed',
  });
});

test('restoring a backup predating a missed upgrade clears the warning; a newer one keeps it', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION);

  const earlier = await createBackup(
    { ...pretendPlace(home.path), now: () => new Date(2026, 10, 19, 9, 0, 0) },
    'manual',
  );

  const later = await createBackup(
    { ...pretendPlace(home.path), now: () => new Date(2026, 10, 21, 9, 0, 0) },
    'manual',
  );

  const missed = {
    action: 'backup' as const,
    outcome: 'skipped' as const,
    at: new Date(2026, 10, 20, 9, 0, 0).toISOString(),
    message: 'Under 1 GB of disk is free.',
  };

  await writeState(home.path, { build: '0.2.0 (bbbbbbb)', missedUpgradeBackup: missed });
  await writePending(home.path, { action: 'restore', name: later.name, at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path));
  expect(readState(home.path).missedUpgradeBackup).toEqual(missed);

  await writePending(home.path, { action: 'restore', name: earlier.name, at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path, { now: () => new Date(2026, 10, 20, 9, 0, 5) }));
  expect(readState(home.path).last).toMatchObject({ action: 'restore', outcome: 'done' });
  expect(readState(home.path).missedUpgradeBackup).toBeUndefined();
});

test('a newer database leaves backups and recorded build untouched at start', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION + 1);
  await writeSettings(home.path, { beforeUpdates: true, keep: 1 });
  await writeState(home.path, { build: '0.2.0 (bbbbbbb)' });

  const existing = await createBackup(pretendPlace(home.path), 'update');

  await backUpAtStart(starting(home.path, { build: '0.1.0 (aaaaaaa)' }));
  expect(await backupNames(home.path)).toEqual([existing.name]);
  expect(readState(home.path).build).toBe('0.2.0 (bbbbbbb)');
});

test('a cleanly closed WAL database triggers the pinned upgrade backup', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION - 1);

  const path = join(home.path, '.config/visor/state.sqlite');
  const db = new Database(path, { strict: true });

  db.run('PRAGMA journal_mode = WAL; PRAGMA wal_checkpoint(TRUNCATE);');
  db.close(true);
  await rm(`${path}-wal`, { force: true });
  await rm(`${path}-shm`, { force: true });

  await writeSettings(home.path, { beforeUpdates: false, keep: 3 });
  await backUpAtStart(starting(home.path, { build: '0.2.0 (bbbbbbb)' }));

  expect((await readBackups(home.path)).map(({ made }) => made)).toEqual(['upgrade']);
});

test('repeated failed starts on the same build do not accumulate duplicate pinned backups', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION - 1);
  await writeSettings(home.path, { beforeUpdates: true, keep: 3 });

  await backUpAtStart(
    starting(home.path, {
      build: '0.2.0 (bbbbbbb)',
      now: () => new Date(2026, 10, 20, 9, 0, 0),
    }),
  );

  const [first] = await backupNames(home.path);

  expect(first).toBeString();
  expect(readState(home.path).pinnedUpgrade).toEqual({
    name: first,
    build: '0.2.0 (bbbbbbb)',
  });

  await backUpAtStart(
    starting(home.path, {
      build: '0.2.0 (bbbbbbb)',
      now: () => new Date(2026, 10, 20, 9, 1, 0),
    }),
  );
  expect(await backupNames(home.path)).toEqual([first]);

  await clearPinnedUpgrade(home.path);
  await backUpAtStart(
    starting(home.path, {
      build: '0.2.0 (bbbbbbb)',
      now: () => new Date(2026, 10, 20, 9, 2, 0),
    }),
  );
  expect(await backupNames(home.path)).toHaveLength(2);

  const second = (await backupNames(home.path))[1] ?? '';

  await deleteBackup(home.path, second);
  await backUpAtStart(
    starting(home.path, {
      build: '0.2.0 (bbbbbbb)',
      now: () => new Date(2026, 10, 20, 9, 3, 0),
    }),
  );
  expect(await backupNames(home.path)).toHaveLength(2);
});

test('newestCompatibleUpgradeBackup skips pins from newer storage formats', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION + 1);

  const onlyNewer = await createBackup(
    { ...pretendPlace(home.path), now: () => new Date(2026, 10, 21, 9, 0, 0) },
    'upgrade',
    '0.3.0 (ccccccc)',
  );

  expect(await newestCompatibleUpgradeBackup(home.path)).toBeUndefined();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION);

  const compatible = await createBackup(
    { ...pretendPlace(home.path), now: () => new Date(2026, 10, 20, 9, 0, 0) },
    'upgrade',
    '0.2.0 (bbbbbbb)',
  );

  expect((await newestCompatibleUpgradeBackup(home.path))?.name).toBe(compatible.name);
  expect(onlyNewer.name > compatible.name).toBe(true);
});

test('records missedUpgradeBackup when startup fails before inspecting and via ensureUpgradeBackupTracked', async () => {
  await using home = await temporaryHome();

  await withDatabase(home.path, CURRENT_SQLITE_SCHEMA_VERSION - 1);

  const partial = join(backupsDirectory(home.path), '20261120-080000.partial');
  const inner = join(partial, 'locked');

  await put(join(inner, 'file'), 'x');
  await chmod(partial, 0o500);

  try {
    await backUpAtStart(starting(home.path, { build: '0.2.0 (bbbbbbb)' }));
  } finally {
    await chmod(partial, 0o700);
  }

  expect(readState(home.path).missedUpgradeBackup).toMatchObject({
    action: 'backup',
    outcome: 'failed',
  });

  await writeState(home.path, {
    build: '0.1.0 (aaaaaaa)',
    missedUpgradeBackup: {
      action: 'backup',
      outcome: 'skipped',
      at: new Date(2026, 9, 1, 9, 0, 0).toISOString(),
      message: 'old warning',
    },
  });

  const startedAt = new Date(2026, 10, 20, 9, 0, 0).getTime();

  await ensureUpgradeBackupTracked(
    home.path,
    '0.2.0 (bbbbbbb)',
    startedAt,
    () => new Date(startedAt + 100),
  );
  expect(readState(home.path).missedUpgradeBackup).toEqual({
    action: 'backup',
    outcome: 'failed',
    at: new Date(startedAt + 100).toISOString(),
    message: 'Visor could not check backups before upgrading.',
  });

  const recorded = readState(home.path).missedUpgradeBackup;

  await ensureUpgradeBackupTracked(
    home.path,
    '0.2.0 (bbbbbbb)',
    startedAt,
    () => new Date(startedAt + 500),
  );
  expect(readState(home.path).missedUpgradeBackup).toEqual(recorded);

  const pin = await createBackup(pretendPlace(home.path), 'upgrade', '0.2.0 (bbbbbbb)');

  await writeState(home.path, { pinnedUpgrade: { name: pin.name, build: '0.2.0 (bbbbbbb)' } });
  await ensureUpgradeBackupTracked(
    home.path,
    '0.2.0 (bbbbbbb)',
    startedAt,
    () => new Date(startedAt + 1000),
  );
  expect(readState(home.path).missedUpgradeBackup).toBeUndefined();
});

test('pruning moves doomed update backups aside before finishPrune deletes them, and next start sweeps any left behind', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writeSettings(home.path, { beforeUpdates: true, keep: 1 });

  await createBackup(
    { ...pretendPlace(home.path), now: () => new Date(2026, 10, 20, 9, 0, 0) },
    'update',
    '0.1.0 (aaaaaaa)',
  );

  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });

  const backupFolders = async () =>
    (await readdir(backupsDirectory(home.path))).filter((entry) => !entry.endsWith('.json'));

  const second = await backUpAtStart(
    starting(home.path, {
      build: '0.2.0 (bbbbbbb)',
      now: () => new Date(2026, 10, 20, 9, 1, 0),
    }),
  );

  expect((await readBackups(home.path)).map(({ build }) => build)).toEqual(['0.2.0 (bbbbbbb)']);
  expect(second.finishPrune).toBeFunction();
  expect(await backupFolders()).toHaveLength(2);

  await second.finishPrune?.();
  expect(await backupFolders()).toEqual(await backupNames(home.path));

  await backUpAtStart(
    starting(home.path, {
      build: '0.3.0 (ccccccc)',
      now: () => new Date(2026, 10, 20, 9, 2, 0),
    }),
  );

  expect((await readBackups(home.path)).map(({ build }) => build)).toEqual(['0.3.0 (ccccccc)']);
  expect(await backupFolders()).toHaveLength(2);

  const settled = await backUpAtStart(
    starting(home.path, {
      build: '0.3.0 (ccccccc)',
      now: () => new Date(2026, 10, 20, 9, 3, 0),
    }),
  );

  expect(settled.finishPrune).toBeUndefined();
  expect(await backupFolders()).toEqual(await backupNames(home.path));
});
