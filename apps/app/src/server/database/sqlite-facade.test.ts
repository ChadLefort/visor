import { Database } from 'bun:sqlite';
import { afterEach, expect, it, spyOn } from 'bun:test';
import { existsSync } from 'node:fs';

import type { SqliteExecutor } from '@earendil-works/pi-durable/storage/sqlite';
import { eventually } from '@visor/testing/eventually.fixture';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { createSettingsRepository } from '~/server/settings/repository';

import { DatabaseAccess } from './access';
import { createSqliteFacade } from './sqlite-facade';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const memory = () => {
  const db = new Database(':memory:');

  db.run('CREATE TABLE fixture (value INTEGER)');

  const access = new DatabaseAccess();

  cleanups.push(() => access.close(() => db.close()));

  return { db, access, facade: createSqliteFacade(db, access) };
};

it('holds a transaction across awaits and queues unrelated reads without blocking the event loop', async () => {
  const { db, access, facade } = memory();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let observed = false;
  let observedInside: boolean | undefined;

  const transaction = facade.transaction(async (tx) => {
    await tx.run('INSERT INTO fixture VALUES (?)', 17);
    entered.resolve();
    await release.promise;
    await tx.get('SELECT 1');
    observedInside = observed;
  });

  await entered.promise;

  const read = access.run(() => {
    observed = true;

    return db.query('SELECT value FROM fixture').get();
  });

  release.resolve();
  await transaction;
  expect(observedInside).toBe(false);
  expect(await read).toEqual({ value: 17 });
});

it('rolls back before rejecting with the callback error and invalidates retained handles', async () => {
  const { facade } = memory();
  let retained: SqliteExecutor | undefined;
  const original = new Error('fixture callback failed');

  await expect(
    facade.transaction(async (tx) => {
      retained = tx;
      await tx.run('INSERT INTO fixture VALUES (1)');
      throw original;
    }),
  ).rejects.toBe(original);
  expect(await facade.all('SELECT value FROM fixture')).toEqual([]);

  if (!retained) throw new Error('Missing transaction handle.');

  await expect(retained.exec('SELECT 1')).rejects.toThrow('no longer active');
  await facade.transaction(async (tx) => {
    retained = tx;
  });
  await expect(retained.exec('SELECT 1')).rejects.toThrow('no longer active');
});

it('distinguishes rollback failure and leaves closing the native connection to its owner', async () => {
  const { db, access, facade } = memory();

  await expect(
    facade.transaction(async (tx) => {
      await tx.exec('ROLLBACK');
      throw new Error('fixture failure after rollback');
    }),
  ).rejects.toBeInstanceOf(AggregateError);
  await facade.close();
  await expect(facade.get('SELECT 1')).rejects.toThrow('closed');
  expect(await access.run(() => db.query('SELECT 1 AS value').get())).toEqual({ value: 1 });
});

it('cancels queued admission but never releases ownership of a running cancelled callback', async () => {
  const { facade, access } = memory();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const controller = new AbortController();

  const operation = access.run(async () => {
    started.resolve();
    await release.promise;
  }, controller.signal);

  await started.promise;
  controller.abort();

  const queued = new AbortController();

  const refused = access.run(() => {
    throw new Error('Cancelled work ran.');
  }, queued.signal);

  queued.abort();
  await expect(refused).rejects.toMatchObject({
    name: 'AbortError',
    message: 'Database operation cancelled before admission.',
  });
  let read = false;

  const next = facade.get('SELECT 1').then(() => {
    read = true;
  });

  // oxlint-disable-next-line visor/test-sleeps -- gives the queued read a turn to run early, which no event can show it did not
  await Bun.sleep(0);
  expect(read).toBe(false);
  release.resolve();
  await Promise.all([operation, next]);
  expect(read).toBe(true);
});

it('serializes auth and settings/favorite writes behind a held SDK transaction without retries or dirty reads', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const settings = await createSettingsRepository(fixture.store);
  const initial = await settings.read();
  const sdk = createSqliteFacade(fixture.store.connection, fixture.store.access);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  const held = sdk.transaction(async (tx) => {
    await tx.get('SELECT 1');
    started.resolve();
    await release.promise;
  });

  await started.promise;
  let completed = 0;

  const admissions = spyOn(fixture.store.access, 'run');

  const login = fixture.auth
    .signIn(new Headers({ origin: 'http://127.0.0.1:4310' }), fixture.credentials)
    .then((response) => {
      completed++;

      return response;
    });

  const update = settings
    .update({ revision: 1, settings: { ...initial.settings, workflowDefaultMode: 'auto' } })
    .then((value) => {
      completed++;

      return value;
    });

  const favorite = settings.favorites.set('fixture/model', true).then(() => {
    completed++;
  });

  // Each is waiting its turn behind the held transaction.
  await eventually(() => admissions.mock.calls.length >= 3);
  // oxlint-disable-next-line visor/test-sleeps -- gives the queued writes a turn to finish early, which no event can show they did not
  await Bun.sleep(0);
  expect(completed).toBe(0);
  admissions.mockRestore();
  release.resolve();
  await held;

  const [response, saved] = await Promise.all([login, update, favorite]);

  expect(response.status).toBe(200);
  expect(saved.revision).toBe(2);
  expect(await settings.favorites.read()).toEqual(['fixture/model']);
  expect(completed).toBe(3);
  await sdk.close();
});

it('keeps the owner lock until a running transaction settles and the native connection closes', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const sdk = createSqliteFacade(fixture.store.connection, fixture.store.access);
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  const transaction = sdk.transaction(async () => {
    started.resolve();
    await release.promise;
  });

  await started.promise;

  const closing = fixture.store.close();

  await expect(fixture.store.access.run(() => 1)).rejects.toThrow('closed');
  expect(fixture.store.connection.query('SELECT 1 AS value').get()).toEqual({ value: 1 });
  expect(existsSync(`${fixture.database}.lock`)).toBe(true);
  release.resolve();
  await Promise.all([transaction, closing]);
  expect(existsSync(`${fixture.database}.lock`)).toBe(false);
});

it('bounds waiting admissions instead of accepting an unbounded queue', async () => {
  const { access, db } = memory();
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();

  const held = access.run(async () => {
    started.resolve();
    await release.promise;
  });

  await started.promise;

  const pending = Array.from({ length: 1024 }, () => access.run(() => 1));

  await expect(access.run(() => 2)).rejects.toThrow('queue is full');
  let closed = false;

  const closing = access.close(() => {
    db.close();
    closed = true;
  });

  await expect(access.run(() => 3)).rejects.toThrow('closed');
  expect(closed).toBe(false);
  release.resolve();
  await Promise.all([held, ...pending, closing]);
  expect(closed).toBe(true);
});
