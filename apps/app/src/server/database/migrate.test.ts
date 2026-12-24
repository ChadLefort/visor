import { Database } from 'bun:sqlite';
import { afterEach, expect, it } from 'bun:test';
import { chmod, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { generateSQLiteDrizzleJson, generateSQLiteMigration } from 'drizzle-kit/api';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import type { MigrationMeta } from 'drizzle-orm/migrator';

import { sqlText } from '~/build/sql-text';
import { deviceBinding, sessionContext } from '~/server/database/schema';

import { runDatabaseCli } from './commands';
import { embeddedSource } from './embedded-source';
import { embeddedMigrations, migrateDatabase, migrationsTable } from './migrate';
import journal from './migrations/meta/_journal.json';
import { openOwnedStore } from './owned-store';
import * as schema from './schema';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const temporaryDirectory = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-migrate-'));

  cleanups.push(() => rm(directory, { recursive: true, force: true }));

  return directory;
};

const tableNames = (connection: Database) =>
  connection
    .query<{ name: string }, []>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all()
    .map(({ name }) => name);

const memoryDatabase = () => {
  const connection = new Database(':memory:', { strict: true });

  connection.run('PRAGMA foreign_keys = ON');

  return { connection, db: drizzle(connection, { schema }) };
};

const recorded = (connection: Database) =>
  connection
    .query<{ hash: string; created: number }, []>(
      `SELECT hash, created_at AS created FROM ${migrationsTable} ORDER BY created_at`,
    )
    .all();

const migrations = embeddedMigrations();

const recordOf = (list: MigrationMeta[]) =>
  list.map(({ hash, folderMillis: directoryMillis }) => ({ hash, created: directoryMillis }));

const later: MigrationMeta = {
  sql: ['CREATE TABLE `durable_later` (`id` text PRIMARY KEY NOT NULL)'],
  bps: true,
  folderMillis: (migrations.at(-1)?.folderMillis ?? 0) + 1,
  hash: 'later',
};

const seedOwner = (connection: Database, password: string | null) => {
  const now = Date.now();

  connection.run(
    `INSERT INTO durable_auth_user (id, name, email, email_verified, image, created_at, updated_at, username, display_username) VALUES ('owner', 'Owner', 'owner@example.invalid', 0, NULL, ?, ?, 'owner', 'owner'), ('other', 'Other', 'other@example.invalid', 0, NULL, ?, ?, 'other', 'other')`,
    [now, now, now, now],
  );
  connection.run(
    `INSERT INTO durable_auth_account (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES ('credential', 'owner', 'credential', 'owner', ?, ?, ?)`,
    [password, now, now],
  );
  connection.run(`INSERT INTO durable_owner VALUES (1, 'owner')`);

  for (const { id, userId } of [
    { id: 'first', userId: 'owner' },
    { id: 'second', userId: 'owner' },
    { id: 'others', userId: 'other' },
  ]) {
    connection.run(
      `INSERT INTO durable_auth_session (id, expires_at, token, created_at, updated_at, user_id) VALUES (?, ?, ?, ?, ?, ?)`,
      [id, now + 60_000, `token-${id}`, now, now, userId],
    );
  }
};

const contexts = (connection: Database) =>
  connection
    .query<{ session_id: string; source: string; device_id: string | null }, []>(
      'SELECT session_id, source, device_id FROM durable_session_context ORDER BY session_id',
    )
    .all();

const openStore = async (database: string) => {
  const store = await openOwnedStore({ database });

  cleanups.push(() => store.close());

  return store;
};

it('migrates a brand-new profile to the newest migration', async () => {
  const directory = await temporaryDirectory();
  const store = await openOwnedStore({ database: join(directory, 'state.sqlite'), create: true });

  cleanups.push(() => store.close());

  expect(recorded(store.connection)).toEqual(recordOf(migrations));
  expect(tableNames(store.connection)).not.toContain('durable_app_migration');
  expect(tableNames(store.connection)).toContain('durable_session_context');
  expect(contexts(store.connection)).toEqual([]);
});

it('runs only the new migrations on a profile already on Drizzle', async () => {
  const { connection, db } = memoryDatabase();

  migrateDatabase(db);
  connection.run(`INSERT INTO durable_secret VALUES ('kept', 'value')`);
  migrateDatabase(db);
  migrateDatabase(db, [...migrations, later]);

  expect(recorded(connection)).toEqual(recordOf([...migrations, later]));
  expect(connection.query('SELECT value FROM durable_secret').get()).toEqual({ value: 'value' });
});

it("merges the two profiles' favorites into one list", () => {
  const { connection, db } = memoryDatabase();

  migrateDatabase(db, migrations.slice(0, 3));
  connection.run(
    `INSERT INTO durable_model_favorite (profile, reference, favorite) VALUES
      ('personal', 'anthropic/both', 1), ('work', 'anthropic/both', 1),
      ('personal', 'openai/personal-only', 1), ('work', 'openai/work-unstarred', 0),
      ('personal', 'openai/mixed', 0), ('work', 'openai/mixed', 1)`,
  );
  migrateDatabase(db);

  expect(
    connection.query('SELECT reference FROM durable_model_favorite ORDER BY reference').all(),
  ).toEqual([
    { reference: 'anthropic/both' },
    { reference: 'openai/mixed' },
    { reference: 'openai/personal-only' },
  ]);
  expect(connection.query('SELECT count(*) AS count FROM durable_model_visibility').get()).toEqual({
    count: 0,
  });
});

it('refuses a profile from a newer build', () => {
  const newer = memoryDatabase();

  migrateDatabase(newer.db, [...migrations, later]);
  expect(() => migrateDatabase(newer.db)).toThrow('Unsupported application database schema');
});

it('keeps a rebuilt parent table from cascading into its children', () => {
  const { connection, db } = memoryDatabase();

  migrateDatabase(db);
  seedOwner(connection, 'fixture-hash');

  // What drizzle-kit writes to change a column SQLite can't ALTER: copy, drop, rename.
  const rebuild: MigrationMeta = {
    ...later,
    hash: 'rebuild',
    sql: [
      'CREATE TABLE `__new_durable_auth_user` (`id` text PRIMARY KEY NOT NULL, `name` text NOT NULL, `email` text NOT NULL, `email_verified` integer NOT NULL, `image` text, `created_at` integer NOT NULL, `updated_at` integer NOT NULL, `username` text, `display_username` text, `two_factor_enabled` integer DEFAULT false)',
      'INSERT INTO `__new_durable_auth_user` SELECT * FROM `durable_auth_user`',
      'DROP TABLE `durable_auth_user`',
      'ALTER TABLE `__new_durable_auth_user` RENAME TO `durable_auth_user`',
    ],
  };

  migrateDatabase(db, [...migrations, rebuild]);

  expect(connection.query('SELECT count(*) AS count FROM durable_auth_session').get()).toEqual({
    count: 3,
  });
  expect(connection.query('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });
});

it('rolls back a migration that breaks a reference, and refuses it again on the next open', () => {
  const { connection, db } = memoryDatabase();

  const dangling: MigrationMeta = {
    ...later,
    hash: 'dangling',
    sql: [
      "INSERT INTO `durable_session_context` (`session_id`, `source`) VALUES ('missing', 'password')",
    ],
  };

  migrateDatabase(db);
  expect(() => migrateDatabase(db, [...migrations, dangling])).toThrow('broken references');
  expect(connection.query('PRAGMA foreign_keys').get()).toEqual({ foreign_keys: 1 });

  // Nothing of it stayed: no row and no record, so the next open tries it again rather than trusting it.
  expect(connection.query('SELECT count(*) AS count FROM durable_session_context').get()).toEqual({
    count: 0,
  });
  expect(
    connection
      .query("SELECT count(*) AS count FROM durable_drizzle_migrations WHERE hash = 'dangling'")
      .get(),
  ).toEqual({ count: 0 });
  expect(() => migrateDatabase(db, [...migrations, dangling])).toThrow('broken references');
});

it('has a migration for every schema change, and embeds each one', async () => {
  const snapshot = JSON.parse(
    await readFile(
      join(
        import.meta.dir,
        `migrations/meta/${String(journal.entries.length - 1).padStart(4, '0')}_snapshot.json`,
      ),
      'utf8',
    ),
  );

  const current = await generateSQLiteDrizzleJson({ ...schema, deviceBinding, sessionContext });

  expect(await generateSQLiteMigration(snapshot, current)).toEqual([]);
  expect(await readFile(join(import.meta.dir, 'migrations/embedded.ts'), 'utf8')).toBe(
    embeddedSource(journal.entries.map(({ tag }) => tag)),
  );

  const check = Bun.spawn([process.execPath, join(import.meta.dir, 'cli.ts'), 'check'], {
    stdout: 'pipe',
    stderr: 'pipe',
  });

  expect(await check.exited).toBe(0);
});

it('migrates from a bundle with no migration files beside it', async () => {
  const directory = await temporaryDirectory();
  const { build } = await import('vite');

  const bunBuild = await Bun.build({
    entrypoints: [join(import.meta.dir, 'migrate.ts')],
    outdir: join(directory, 'bun'),
    target: 'bun',
  });

  expect(bunBuild.success).toBe(true);

  await build({
    configFile: false,
    logLevel: 'silent',
    root: directory,
    plugins: [sqlText()],
    resolve: { tsconfigPaths: true },
    ssr: { noExternal: true },
    build: {
      ssr: join(import.meta.dir, 'migrate.ts'),
      outDir: join(directory, 'vite'),
      emptyOutDir: true,
    },
  });

  const viteBundle = [...new Bun.Glob('migrate.*').scanSync(join(directory, 'vite'))][0] ?? '';
  const drizzleDriver = Bun.resolveSync('drizzle-orm/bun-sqlite', import.meta.dir);

  for (const bundle of [join(directory, 'bun/migrate.js'), join(directory, 'vite', viteBundle)]) {
    const child = Bun.spawn(
      [
        process.execPath,
        '--eval',
        `
        import { Database } from 'bun:sqlite';
        const { drizzle } = await import(${JSON.stringify(drizzleDriver)});
        const { migrateDatabase } = await import(${JSON.stringify(bundle)});
        const connection = new Database(':memory:');
        migrateDatabase(drizzle(connection));
        console.log(connection.query("SELECT count(*) AS count FROM ${migrationsTable}").get().count);
        `,
      ],
      { cwd: directory, stdout: 'pipe', stderr: 'pipe' },
    );

    expect(await child.exited).toBe(0);
    expect((await new Response(child.stdout).text()).trim()).toBe(String(migrations.length));
  }
});

it('migrates a profile from the command line, and refuses one a backend owns', async () => {
  const database = join(await temporaryDirectory(), 'state.sqlite');

  new Database(database).close(true);
  await chmod(database, 0o600);

  await expect(runDatabaseCli(['migrate'])).rejects.toThrow('Give one database path');
  await expect(runDatabaseCli(['studio'])).rejects.toThrow('Give one database path');

  const store = await openStore(database);

  await expect(runDatabaseCli(['migrate', database])).rejects.toThrow('A running backend owns');
  await store.close();
  await runDatabaseCli(['migrate', database]);

  const check = new Database(database, { readonly: true });

  expect(recorded(check)).toEqual(recordOf(migrations));
  check.close();
});
