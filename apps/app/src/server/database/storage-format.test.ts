import { Database } from 'bun:sqlite';
import { afterEach, expect, test } from 'bun:test';
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { CURRENT_SQLITE_SCHEMA_VERSION } from '@earendil-works/pi-durable/storage/sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';

import { embeddedMigrations, migrateDatabase, migrationsTable } from './migrate';
import * as schema from './schema';
import { inspectStorageFormat, newerStorageRefusal } from './storage-format';

const directories: string[] = [];

const tempDirectory = async () => {
  const path = await mkdtemp(join(tmpdir(), 'visor-storage-format-'));

  directories.push(path);

  return path;
};

const writePiVersion = (connection: Database, version: number) => {
  connection.run(
    'CREATE TABLE IF NOT EXISTS durable_schema (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL) STRICT',
  );
  connection.run(
    'INSERT INTO durable_schema (singleton, version) VALUES (1, ?) ON CONFLICT(singleton) DO UPDATE SET version = excluded.version',
    [version],
  );
};

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

test('treats missing, zero-byte and empty databases as fresh without creating files', async () => {
  const directory = await tempDirectory();
  const missing = join(directory, 'missing.sqlite');

  expect(inspectStorageFormat(missing)).toEqual({ status: 'fresh' });
  expect(await Bun.file(missing).exists()).toBe(false);

  const empty = join(directory, 'empty.sqlite');

  await writeFile(empty, '');
  expect(inspectStorageFormat(empty)).toEqual({ status: 'fresh' });

  const blank = join(directory, 'blank.sqlite');

  new Database(blank).close(true);
  expect(inspectStorageFormat(blank)).toEqual({ status: 'fresh' });

  const text = join(directory, 'not-sqlite.sqlite');

  await writeFile(text, 'not a database');
  expect(inspectStorageFormat(text)).toEqual({
    status: 'unreadable',
    reason: expect.any(String),
  });
});

test('reports current, upgrade and newer across Pi Durable and Drizzle versions read-only', async () => {
  const directory = await tempDirectory();
  const migrations = embeddedMigrations();
  const current = join(directory, 'current.sqlite');
  const currentDb = new Database(current, { strict: true });

  writePiVersion(currentDb, CURRENT_SQLITE_SCHEMA_VERSION);
  migrateDatabase(drizzle(currentDb, { schema }));
  currentDb.close(true);

  const before = (await stat(current)).mtimeMs;

  expect(inspectStorageFormat(current)).toEqual({ status: 'current' });
  expect((await stat(current)).mtimeMs).toBe(before);

  const olderPi = join(directory, 'older-pi.sqlite');
  const olderPiDb = new Database(olderPi, { strict: true });

  writePiVersion(olderPiDb, CURRENT_SQLITE_SCHEMA_VERSION - 1);
  migrateDatabase(drizzle(olderPiDb, { schema }));
  olderPiDb.close(true);
  expect(inspectStorageFormat(olderPi)).toEqual({
    status: 'upgrade',
    piUpgrade: true,
    pendingMigrations: 0,
  });

  const olderDrizzle = join(directory, 'older-drizzle.sqlite');
  const olderDrizzleDb = new Database(olderDrizzle, { strict: true });

  writePiVersion(olderDrizzleDb, CURRENT_SQLITE_SCHEMA_VERSION);
  migrateDatabase(drizzle(olderDrizzleDb, { schema }), migrations.slice(0, 2));
  olderDrizzleDb.close(true);
  expect(inspectStorageFormat(olderDrizzle)).toEqual({
    status: 'upgrade',
    piUpgrade: false,
    pendingMigrations: migrations.length - 2,
  });

  const newerPi = join(directory, 'newer-pi.sqlite');
  const newerPiDb = new Database(newerPi, { strict: true });

  writePiVersion(newerPiDb, CURRENT_SQLITE_SCHEMA_VERSION + 1);
  newerPiDb.close(true);
  expect(inspectStorageFormat(newerPi)).toEqual({
    status: 'newer',
    piVersion: CURRENT_SQLITE_SCHEMA_VERSION + 1,
    expectedPiVersion: CURRENT_SQLITE_SCHEMA_VERSION,
    unknownMigrations: 0,
  });

  const unknownHash = join(directory, 'unknown-hash.sqlite');
  const unknownHashDb = new Database(unknownHash, { strict: true });

  writePiVersion(unknownHashDb, CURRENT_SQLITE_SCHEMA_VERSION - 1);
  migrateDatabase(drizzle(unknownHashDb, { schema }), migrations.slice(0, 1));
  unknownHashDb.run(`INSERT INTO ${migrationsTable} ("hash", "created_at") VALUES (?, ?)`, [
    'unknown-hash',
    migrations[0]?.folderMillis ?? 1,
  ]);
  unknownHashDb.close(true);
  expect(inspectStorageFormat(unknownHash)).toMatchObject({
    status: 'newer',
    unknownMigrations: 1,
  });
});

test('reads uncheckpointed WAL schema updates without mutating the database', async () => {
  const directory = await tempDirectory();
  const path = join(directory, 'wal.sqlite');
  const writer = new Database(path, { strict: true });

  try {
    writer.run('PRAGMA journal_mode = WAL; PRAGMA wal_autocheckpoint = 0;');
    writePiVersion(writer, CURRENT_SQLITE_SCHEMA_VERSION);
    writer.run('UPDATE durable_schema SET version = ? WHERE singleton = 1', [
      CURRENT_SQLITE_SCHEMA_VERSION + 1,
    ]);

    expect(inspectStorageFormat(path)).toMatchObject({
      status: 'newer',
      piVersion: CURRENT_SQLITE_SCHEMA_VERSION + 1,
    });

    const crashed = join(directory, 'crashed');
    const crashedDb = join(crashed, 'state.sqlite');
    const crashedWal = `${crashedDb}-wal`;

    await mkdir(crashed);
    await copyFile(path, crashedDb);
    await copyFile(`${path}-wal`, crashedWal);
    await chmod(crashedDb, 0o400);
    await chmod(crashedWal, 0o400);

    const dbBytesBefore = await readFile(crashedDb);
    const walBytesBefore = await readFile(crashedWal);

    expect(inspectStorageFormat(crashedDb)).toMatchObject({
      status: 'newer',
      piVersion: CURRENT_SQLITE_SCHEMA_VERSION + 1,
    });
    expect((await readdir(crashed)).sort()).toEqual(['state.sqlite', 'state.sqlite-wal']);
    expect(Buffer.compare(await readFile(crashedDb), dbBytesBefore)).toBe(0);
    expect(Buffer.compare(await readFile(crashedWal), walBytesBefore)).toBe(0);
  } finally {
    writer.close(true);
  }
});

test('reads a cleanly closed WAL database with no -wal or -shm without leaving sidecars', async () => {
  const directory = await tempDirectory();
  const path = join(directory, 'stopped.sqlite');
  const db = new Database(path, { strict: true });

  db.run('PRAGMA journal_mode = WAL;');
  writePiVersion(db, CURRENT_SQLITE_SCHEMA_VERSION - 1);
  migrateDatabase(drizzle(db, { schema }));
  db.run('PRAGMA wal_checkpoint(TRUNCATE);');
  db.close(true);
  await rm(`${path}-wal`, { force: true });
  await rm(`${path}-shm`, { force: true });

  expect(await readdir(directory)).toEqual(['stopped.sqlite']);

  const plainReadonly = new Database(path, { readonly: true, strict: true });

  try {
    expect(() =>
      plainReadonly.query('SELECT version FROM durable_schema WHERE singleton = 1').get(),
    ).toThrow('unable to open database file');
  } finally {
    plainReadonly.close(true);
  }

  const before = (await stat(path)).mtimeMs;

  expect(inspectStorageFormat(path)).toEqual({
    status: 'upgrade',
    piUpgrade: true,
    pendingMigrations: 0,
  });
  expect(await readdir(directory)).toEqual(['stopped.sqlite']);
  expect((await stat(path)).mtimeMs).toBe(before);
});

test('formats the newer-storage refusal with or without a pre-upgrade backup', () => {
  const withBackup = newerStorageRefusal({
    name: '20261120-090000-aaaaaaaaa',
    at: new Date(2026, 10, 20, 9, 0, 0).toISOString(),
  });

  expect(withBackup).toEqual({
    code: 'newer-storage',
    message: 'This data was upgraded by a newer Visor.',
    detail:
      'Install that version, or restore the backup from Nov 20, 2026 (20261120-090000-aaaaaaaaa) with visor durable restore 20261120-090000-aaaaaaaaa or bun run profile restore 20261120-090000-aaaaaaaaa.',
  });

  const withoutBackup = newerStorageRefusal();

  expect(withoutBackup.message).toBe('This data was upgraded by a newer Visor.');
  expect(withoutBackup.detail).toContain('visor durable restore <name>');
  expect(withoutBackup.detail).toContain('bun run profile restore <name>');
});
