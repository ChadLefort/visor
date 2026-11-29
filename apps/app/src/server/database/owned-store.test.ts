import { Database } from 'bun:sqlite';
import type { Statement } from 'bun:sqlite';
import { afterEach, expect, it, mock, spyOn } from 'bun:test';
import { existsSync } from 'node:fs';
import { chmod, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createAuthFixture } from '~/server/auth/auth.fixture';

import { openOwnedStore } from './owned-store';
import { user } from './schema';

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

  initial.exec(
    'CREATE TABLE durable_drizzle_migrations(id SERIAL PRIMARY KEY, hash text NOT NULL, created_at numeric);INSERT INTO durable_drizzle_migrations(hash, created_at) VALUES(0, 99999999999999)',
  );
  initial.close(true);
  await chmod(database, 0o600);
  let retained: Statement | undefined;
  const exec = Database.prototype.exec;

  spyOn(Database.prototype, 'exec').mockImplementation(function (this: Database, sql) {
    if (sql.includes('PRAGMA foreign_keys')) retained = this.prepare('SELECT 1 AS value');

    return exec.call(this, sql);
  });
  await expect(openOwnedStore({ database })).rejects.toThrow(
    'Unsupported application database schema',
  );

  if (!retained) throw new Error('Missing retained initialization statement.');

  expect(() => retained?.get()).toThrow();
  expect(existsSync(`${database}.lock`)).toBe(false);
});
