import { Database } from 'bun:sqlite';
import type { Statement } from 'bun:sqlite';
import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import {
  applySqliteMigrations,
  CURRENT_SQLITE_SCHEMA_VERSION,
  SQLITE_MIGRATIONS,
} from '@earendil-works/pi-durable/storage/sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';

import { createAuthFixture } from '~/server/auth/auth.fixture';

import { DatabaseAccess } from './access';
import { runDatabaseCli } from './commands';
import { embeddedMigrations, migrateDatabase, migrationsTable } from './migrate';
import { openOwnedStore, withProfileLock } from './owned-store';
import { profileHeld } from './profile-lock';
import * as schema from './schema';
import { user } from './schema';
import { createSqliteFacade } from './sqlite-facade';
import { UpgradeRequiredError } from './storage-format';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  mock.restore();

  for (const close of cleanups.splice(0).reverse()) await close();
});

it('finalizes retained ORM and uncached native prepared statements before releasing ownership', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const query = fixture.store.db.select().from(user).prepare();
  const raw = fixture.store.connection.prepare('SELECT id FROM durable_auth_user');

  expect(query.get()).toMatchObject({ id: fixture.owner.id });
  expect(raw.get()).toEqual({ id: fixture.owner.id });
  await fixture.store.close();
  expect(() => query.get()).toThrow();
  expect(() => raw.get()).toThrow();
  expect(existsSync(`${fixture.database}.lock`)).toBe(false);

  const reopened = await openOwnedStore({ database: fixture.database });

  expect(reopened.db.select().from(user).get()).toMatchObject({ id: fixture.owner.id });
  await reopened.close();
});

for (const mode of ['normal', 'failed-open'] as const) {
  it(`retains ownership when strict native close fails during ${mode} cleanup`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'visor-close-failure-'));

    cleanups.push(() => rm(root, { recursive: true, force: true }));

    const module = new URL('./owned-store.ts', import.meta.url).href;

    const child = Bun.spawn(
      [
        process.execPath,
        '--no-env-file',
        '--eval',
        `
    import {Database} from 'bun:sqlite';
    import {existsSync,chmodSync} from 'node:fs';
    const {openOwnedStore}=await import(${JSON.stringify(module)});
    const path=process.env.VISOR_DATABASE;
    const realClose=Database.prototype.close;
    let connection;
    let strict=false;
    const fail=function(force){connection=this;strict=force===true;throw new Error('fixture close failure');};
    if(process.env.CLOSE_MODE==='failed-open') {
      const initial=new Database(path);
      initial.exec('CREATE TABLE durable_drizzle_migrations(id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric);INSERT INTO durable_drizzle_migrations(hash, created_at) VALUES(0, 99999999999999)');
      initial.close(true);chmodSync(path,0o600);
      Object.defineProperty(Database.prototype,'close',{value:fail});
      await openOwnedStore({database:path}).then(()=>{throw new Error('Expected open failure');},()=>{});
    } else {
      const store=await openOwnedStore({database:path,create:true});
      Object.defineProperty(store.connection,'close',{value:fail});
      await store.close().then(()=>{throw new Error('Expected close failure');},()=>{});
    }
    if(!strict||!connection||!existsSync(path+'.lock'))throw new Error('Ownership released after failed native close');
    await openOwnedStore({database:path}).then(()=>{throw new Error('A second owner entered');},()=>{});
    realClose.call(connection,true);
    console.log('strict-close-lock-retained');
  `,
      ],
      {
        env: {
          PATH: process.env.PATH,
          HOME: root,
          VISOR_DATABASE: join(root, 'profile.sqlite'),
          CLOSE_MODE: mode,
        },
        stdout: 'pipe',
        stderr: 'pipe',
      },
    );

    const [status, output, errors] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);

    expect(status).toBe(0);
    expect(errors).toBe('');
    expect(output).toContain('strict-close-lock-retained');
  });
}

it('strictly closes statements retained during failed initialization before releasing ownership', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-failed-open-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  const database = join(root, 'profile.sqlite');
  const initial = new Database(database);

  initial.run(
    'CREATE TABLE durable_drizzle_migrations(id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric);INSERT INTO durable_drizzle_migrations(hash, created_at) VALUES(0, 99999999999999)',
  );
  initial.close(true);
  await chmod(database, 0o600);
  let retained: Statement | undefined;
  const run = Database.prototype.run;

  spyOn(Database.prototype, 'run').mockImplementation(function (this: Database, sql) {
    if (sql.includes('PRAGMA foreign_keys')) retained = this.prepare('SELECT 1 AS value');

    return run.call(this, sql);
  });
  await expect(openOwnedStore({ database })).rejects.toThrow(
    'This data was upgraded by a newer Visor.',
  );

  if (!retained) throw new Error('Missing retained initialization statement.');

  expect(() => retained?.get()).toThrow();
  expect(existsSync(`${database}.lock`)).toBe(false);
});

it('refuses a newer Pi Durable schema before applying pending Drizzle migrations', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-newer-pi-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  const database = join(root, 'profile.sqlite');
  const initial = new Database(database, { strict: true });

  migrateDatabase(drizzle(initial, { schema }), embeddedMigrations().slice(0, 1));
  initial.run(
    'CREATE TABLE durable_schema (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL) STRICT',
  );
  initial.run('INSERT INTO durable_schema (singleton, version) VALUES (1, ?)', [
    CURRENT_SQLITE_SCHEMA_VERSION + 1,
  ]);
  initial.close(true);
  await chmod(database, 0o600);

  await expect(openOwnedStore({ database })).rejects.toThrow(
    'This data was upgraded by a newer Visor.',
  );

  const check = new Database(database, { readonly: true });

  expect(check.query(`SELECT count(*) AS count FROM ${migrationsTable}`).get()).toEqual({
    count: 1,
  });
  check.close(true);
});

it('refuses pending upgrades unless the caller opts in with allowUpgrade', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-upgrade-gate-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  const database = join(root, 'profile.sqlite');
  const migrations = embeddedMigrations();
  const initial = new Database(database, { strict: true });

  migrateDatabase(drizzle(initial, { schema }), migrations.slice(0, 1));
  initial.run(
    'CREATE TABLE durable_schema (singleton INTEGER PRIMARY KEY CHECK (singleton = 1), version INTEGER NOT NULL) STRICT',
  );
  initial.run('INSERT INTO durable_schema (singleton, version) VALUES (1, ?)', [
    CURRENT_SQLITE_SCHEMA_VERSION,
  ]);
  initial.close(true);
  await chmod(database, 0o600);

  await expect(openOwnedStore({ database })).rejects.toBeInstanceOf(UpgradeRequiredError);

  const check = new Database(database, { readonly: true });

  expect(check.query(`SELECT count(*) AS count FROM ${migrationsTable}`).get()).toEqual({
    count: 1,
  });
  check.close(true);

  const upgraded = await openOwnedStore({ database, allowUpgrade: true });

  expect(
    upgraded.connection.query(`SELECT count(*) AS count FROM ${migrationsTable}`).get(),
  ).toEqual({ count: migrations.length });
  await upgraded.close();

  const cliDatabase = join(root, 'cli-migrate.sqlite');
  const partial = new Database(cliDatabase, { strict: true });

  migrateDatabase(drizzle(partial, { schema }), migrations.slice(0, 1));
  partial.close(true);
  await chmod(cliDatabase, 0o600);
  await runDatabaseCli(['migrate', cliDatabase]);

  const cliCheck = new Database(cliDatabase, { readonly: true });

  expect(cliCheck.query(`SELECT count(*) AS count FROM ${migrationsTable}`).get()).toEqual({
    count: migrations.length,
  });
  cliCheck.close(true);
});

it('allows openOwnedStore on a Pi-only upgrade and gates Pi migration at openStorage', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-pi-gate-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  const database = join(root, 'profile.sqlite');
  const initial = new Database(database, { strict: true });
  const access = new DatabaseAccess();

  migrateDatabase(drizzle(initial, { schema }));
  await applySqliteMigrations(createSqliteFacade(initial, access), SQLITE_MIGRATIONS.slice(0, -1));
  await access.close(() => initial.close(true));
  await chmod(database, 0o600);

  const offline = await openOwnedStore({ database });

  await expect(offline.openStorage()).rejects.toBeInstanceOf(UpgradeRequiredError);
  expect(
    offline.connection.query('SELECT version FROM durable_schema WHERE singleton = 1').get(),
  ).toEqual({ version: CURRENT_SQLITE_SCHEMA_VERSION - 1 });
  await offline.close();

  const allowed = await openOwnedStore({ database, allowUpgrade: true });
  const storage = await allowed.openStorage();

  await storage.close(BACKGROUND_CONTEXT);
  expect(
    allowed.connection.query('SELECT version FROM durable_schema WHERE singleton = 1').get(),
  ).toEqual({ version: CURRENT_SQLITE_SCHEMA_VERSION });
  await allowed.close();
});

it('withProfileLock holds ownership across database file replacement and blocks concurrent openers', async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-profile-lock-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));
  await chmod(root, 0o700);

  const database = join(root, 'state.sqlite');

  await writeFile(database, 'before', { mode: 0o600 });

  await withProfileLock(database, async (locked) => {
    expect(await profileHeld(locked)).toBe(true);
    await expect(openOwnedStore({ database: locked })).rejects.toThrow();
    await rename(locked, join(root, 'aside.sqlite'));
    await writeFile(locked, 'after', { mode: 0o600 });
    expect(await profileHeld(locked)).toBe(true);
  });

  expect(await profileHeld(database)).toBe(false);
  expect(existsSync(`${database}.lock`)).toBe(false);
});
