import { constants, Database } from 'bun:sqlite';
import { chmodSync, copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { CURRENT_SQLITE_SCHEMA_VERSION } from '@earendil-works/pi-durable/storage/sqlite';
import { isMissing } from '@visor/shared/fs-errors';
import type { MigrationMeta } from 'drizzle-orm/migrator';

import { embeddedMigrations, inspectDrizzleMigrations, migrationsTable } from './migrate';
import type { RecordedMigration } from './migrate';

const PI_SCHEMA_TABLE = 'durable_schema';

export type ExpectedStorageFormat = {
  piVersion: number;
  migrations: readonly MigrationMeta[];
};

export type StorageFormat =
  | { status: 'fresh' }
  | { status: 'current' }
  | { status: 'upgrade'; piUpgrade: boolean; pendingMigrations: number }
  | { status: 'newer'; piVersion?: number; expectedPiVersion: number; unknownMigrations: number }
  | { status: 'unreadable'; reason: string };

export type NewerStorageBackup = { name: string; at: string };

export type NewerStorageRefusal = {
  code: 'newer-storage';
  message: string;
  detail: string;
};

const defaultExpected = (): ExpectedStorageFormat => ({
  piVersion: CURRENT_SQLITE_SCHEMA_VERSION,
  migrations: embeddedMigrations(),
});

const hasTable = (connection: Database, name: string) =>
  Boolean(
    connection
      .query<{ found: number }, [string]>(
        "SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?",
      )
      .get(name),
  );

const readPiVersion = (connection: Database) => {
  const row = connection
    .query<{ version: number }, []>(`SELECT version FROM ${PI_SCHEMA_TABLE} WHERE singleton = 1`)
    .get();

  return row === null ? undefined : Number(row.version);
};

const readDrizzleRows = (connection: Database) =>
  connection
    .query<RecordedMigration, []>(`SELECT hash, created_at AS created FROM ${migrationsTable}`)
    .all();

export const inspectDatabaseFormat = (
  connection: Database,
  expected: ExpectedStorageFormat = defaultExpected(),
): StorageFormat => {
  const hasPi = hasTable(connection, PI_SCHEMA_TABLE);
  const hasDrizzle = hasTable(connection, migrationsTable);

  if (!hasPi && !hasDrizzle) return { status: 'fresh' };

  const piVersion = hasPi ? readPiVersion(connection) : undefined;

  const drizzle = hasDrizzle
    ? inspectDrizzleMigrations(readDrizzleRows(connection), expected.migrations)
    : { unknown: 0, pending: 0 };

  const piNewer =
    piVersion !== undefined && (!Number.isFinite(piVersion) || piVersion > expected.piVersion);

  if (piNewer || drizzle.unknown > 0) {
    return {
      status: 'newer',
      ...(piVersion !== undefined ? { piVersion } : {}),
      expectedPiVersion: expected.piVersion,
      unknownMigrations: drizzle.unknown,
    };
  }

  const piUpgrade = piVersion !== undefined && piVersion < expected.piVersion;

  if (piUpgrade || drizzle.pending > 0) {
    return { status: 'upgrade', piUpgrade, pendingMigrations: drizzle.pending };
  }

  return { status: 'current' };
};

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

const openAndInspect = (
  target: string,
  options: { readonly: true; strict: true } | { create: false; strict: true } | number,
  expected: ExpectedStorageFormat,
  queryOnly = false,
) => {
  const connection = new Database(target, options);

  try {
    if (queryOnly) connection.run('PRAGMA query_only = ON; PRAGMA busy_timeout = 0;');

    return inspectDatabaseFormat(connection, expected);
  } finally {
    connection.close(true);
  }
};

// oxlint-disable-next-line visor/comments
// SQLite runs WAL recovery and checkpoints on last close even with PRAGMA query_only = ON, so
// inspecting an uncheckpointed -wal without -shm runs against a private copy instead of the live file.
const inspectViaTempCopy = (database: string, expected: ExpectedStorageFormat): StorageFormat => {
  const directory = mkdtempSync(join(tmpdir(), 'visor-format-'));

  try {
    chmodSync(directory, 0o700);

    const copied = join(directory, 'state.sqlite');

    copyFileSync(database, copied);
    chmodSync(copied, 0o600);

    const wal = `${database}-wal`;

    if (existsSync(wal)) {
      const copiedWal = `${copied}-wal`;

      copyFileSync(wal, copiedWal);
      chmodSync(copiedWal, 0o600);
    }

    return openAndInspect(copied, { create: false, strict: true }, expected, true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
};

// oxlint-disable-next-line visor/comments -- Apple's SQLite and others differ on a closed WAL file
// On a cleanly closed WAL file, SQLITE_OPEN_READONLY is refused by Apple's SQLite, and leaves a -wal
// and a -shm behind with others. immutable=1 does neither, but replays no -wal or -journal, and
// only Apple's SQLite reads a file: URL without being told to.
const inspectAtRest = (database: string, expected: ExpectedStorageFormat) => {
  try {
    const format = openAndInspect(
      `${pathToFileURL(resolve(database)).href}?immutable=1`,
      constants.SQLITE_OPEN_READONLY | constants.SQLITE_OPEN_URI,
      expected,
    );

    return existsSync(`${database}-wal`) ? undefined : format;
  } catch {
    return undefined;
  }
};

export const inspectStorageFormat = (
  database: string,
  expected: ExpectedStorageFormat = defaultExpected(),
): StorageFormat => {
  try {
    if (statSync(database).size === 0) return { status: 'fresh' };
  } catch (error) {
    return isMissing(error)
      ? { status: 'fresh' }
      : { status: 'unreadable', reason: errorMessage(error) };
  }

  const hasWal = existsSync(`${database}-wal`);
  const hasShm = existsSync(`${database}-shm`);

  if (hasWal && !hasShm) {
    try {
      return inspectViaTempCopy(database, expected);
    } catch (error) {
      return { status: 'unreadable', reason: errorMessage(error) };
    }
  }

  if (!hasWal && !hasShm && !existsSync(`${database}-journal`)) {
    const atRest = inspectAtRest(database, expected);

    if (atRest) return atRest;
  }

  try {
    return openAndInspect(database, { readonly: true, strict: true }, expected);
  } catch (readonlyError) {
    try {
      return inspectViaTempCopy(database, expected);
    } catch {
      return { status: 'unreadable', reason: errorMessage(readonlyError) };
    }
  }
};

const backupDateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const formatBackupDate = (iso: string) => {
  const date = new Date(iso);

  return Number.isNaN(date.getTime()) ? iso : backupDateFormat.format(date);
};

export const newerStorageRefusal = (backup?: NewerStorageBackup): NewerStorageRefusal => ({
  code: 'newer-storage',
  message: 'This data was upgraded by a newer Visor.',
  detail: backup
    ? `Install that version, or restore the backup from ${formatBackupDate(backup.at)} (${backup.name}) with visor durable restore ${backup.name} or bun run profile restore ${backup.name}.`
    : 'Install that version, or restore an earlier backup with visor durable restore <name> or bun run profile restore <name>.',
});

export class NewerStorageError extends Error {
  readonly refusal: NewerStorageRefusal;

  constructor(backup?: NewerStorageBackup) {
    const refusal = newerStorageRefusal(backup);

    super(`${refusal.message} ${refusal.detail}`);
    this.name = 'NewerStorageError';
    this.refusal = refusal;
  }
}

export class UpgradeRequiredError extends Error {
  constructor() {
    super(
      'This data needs a pre-upgrade backup before it can be upgraded. Start the Visor app or run bun run backend:start once first.',
    );
    this.name = 'UpgradeRequiredError';
  }
}
