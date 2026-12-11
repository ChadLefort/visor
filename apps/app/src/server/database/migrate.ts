import { createHash } from 'node:crypto';

import { getTableName, sql } from 'drizzle-orm';
import type { BunSQLiteDatabase } from 'drizzle-orm/bun-sqlite';
import type { MigrationMeta } from 'drizzle-orm/migrator';

import { migrationFiles } from './migrations/embedded';
import journal from './migrations/meta/_journal.json';
import * as schema from './schema';

type AppDatabase = BunSQLiteDatabase<typeof schema>;

export const migrationsTable = 'durable_drizzle_migrations';

const appTables = Object.values(schema).map(getTableName);

let cachedEmbeddedMigrations: MigrationMeta[] | undefined;

export const embeddedMigrations = (): MigrationMeta[] =>
  (cachedEmbeddedMigrations ??= journal.entries.map((entry) => {
    const query = migrationFiles.get(entry.tag);

    if (query === undefined) throw new Error(`Migration ${entry.tag} is not embedded.`);

    return {
      sql: query.split('--> statement-breakpoint'),
      bps: entry.breakpoints,
      folderMillis: entry.when,
      hash: createHash('sha256').update(query).digest('hex'),
    };
  }));

const tableExists = (db: AppDatabase, name: string) =>
  Boolean(
    db.get(sql`SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ${name}`),
  );

const createMigrationsTable = sql`CREATE TABLE IF NOT EXISTS ${sql.identifier(migrationsTable)} (id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric)`;

export type RecordedMigration = { hash: string; created: number };

const recordedMigrations = (db: AppDatabase): RecordedMigration[] =>
  tableExists(db, migrationsTable)
    ? db.all<RecordedMigration>(
        sql`SELECT hash, created_at AS created FROM ${sql.identifier(migrationsTable)}`,
      )
    : [];

export const inspectDrizzleMigrations = (
  recorded: readonly RecordedMigration[],
  migrations: readonly MigrationMeta[] = embeddedMigrations(),
) => {
  const known = new Set(migrations.map((migration) => migration.hash));
  const latest = migrations.at(-1)?.folderMillis ?? 0;

  const unknown = recorded.filter(({ hash, created }) => {
    const at = Number(created);

    return !Number.isFinite(at) || at > latest || !known.has(String(hash));
  }).length;

  const last = Math.max(
    0,
    ...recorded.map(({ created }) => Number(created)).filter(Number.isFinite),
  );

  const pending = migrations.filter((migration) => migration.folderMillis > last).length;

  return { unknown, pending };
};

const pendingMigrations = (db: AppDatabase, migrations: MigrationMeta[]) => {
  const { unknown, pending } = inspectDrizzleMigrations(recordedMigrations(db), migrations);

  if (unknown > 0) {
    throw new Error('Unsupported application database schema.');
  }

  return pending;
};

const brokenReferences = (db: AppDatabase) =>
  appTables
    .filter((table) => tableExists(db, table))
    .reduce(
      (count, table) =>
        count + db.all(sql`PRAGMA foreign_key_check(${sql.identifier(table)})`).length,
      0,
    );

// Drizzle's own migration loop, the same table, hashes and order as its migrator, with one step it
// can't take: references are checked before COMMIT, so a migration that breaks them rolls back
// rather than leaving the file looking migrated.
const applyMigrations = (db: AppDatabase, migrations: MigrationMeta[], before: number) => {
  const last = Math.max(0, ...recordedMigrations(db).map(({ created }) => Number(created)));

  db.run(sql`BEGIN`);

  try {
    db.run(createMigrationsTable);

    for (const migration of migrations.filter(
      ({ folderMillis: directoryMillis }) => directoryMillis > last,
    )) {
      for (const statement of migration.sql) db.run(sql.raw(statement));

      db.run(
        sql`INSERT INTO ${sql.identifier(migrationsTable)} ("hash", "created_at") VALUES (${migration.hash}, ${migration.folderMillis})`,
      );
    }

    if (brokenReferences(db) > before) {
      throw new Error('A migration left the application database with broken references.');
    }

    db.run(sql`COMMIT`);
  } catch (error) {
    db.run(sql`ROLLBACK`);

    throw error;
  }
};

const runMigrations = (db: AppDatabase, migrations: MigrationMeta[]) => {
  const before = brokenReferences(db);

  // SQLite ignores foreign_keys inside a transaction, so the PRAGMAs in a generated table rebuild do
  // nothing there; switched off here, dropping a rebuilt table can't cascade into its children.
  db.run(sql`PRAGMA foreign_keys = OFF`);

  try {
    applyMigrations(db, migrations, before);
  } finally {
    db.run(sql`PRAGMA foreign_keys = ON`);
  }
};

export const migrateDatabase = (db: AppDatabase, migrations = embeddedMigrations()) => {
  if (pendingMigrations(db, migrations)) runMigrations(db, migrations);
};
