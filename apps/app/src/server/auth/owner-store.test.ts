import { afterEach, expect, it } from 'bun:test';
import { chmod, link, lstat, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { eq } from 'drizzle-orm';

import { openOwnedStore } from '~/server/database/owned-store';
import { account, secrets, user } from '~/server/database/schema';
import { defaultSettings } from '~/server/settings/settings';

import { createAuthFixture } from './auth.fixture';
import { createAuthEngine } from './engine';
import { bootstrapOwner } from './owner-store';
import { openProfileAuthentication } from './service';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const profile = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-bootstrap-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  return { database: join(root, 'profile/app.sqlite'), origin: 'http://127.0.0.1:4310' };
};

const input = {
  username: 'fixture.owner',
  name: 'Fixture Owner',
  email: 'owner@example.invalid',
  password: 'fixture-only-long-password',
};

it('privately bootstraps a password owner once and refuses duplicate owners', async () => {
  const path = await profile();
  const owner = await bootstrapOwner(path, input);

  expect(owner).toMatchObject({ username: input.username, name: input.name });
  expect((await lstat(path.database)).mode & 0o777).toBe(0o600);
  expect((await lstat(join(path.database, '..'))).mode & 0o777).toBe(0o700);
  await expect(bootstrapOwner(path, input)).rejects.toThrow('Owner setup is closed');

  const store = await openOwnedStore(path);

  cleanups.push(store.close);

  const row = store.db.select().from(account).get();

  expect(row?.password).toBeString();
  expect(row?.password).not.toBe(input.password);
  expect(store.db.select().from(secrets).get()?.value).toHaveLength(64);
});

it('serializes bootstrap races and refuses setup while the database process lock is held', async () => {
  const path = await profile();

  const results = await Promise.allSettled([
    bootstrapOwner(path, input),
    bootstrapOwner(path, input),
  ]);

  expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);

  const store = await openOwnedStore(path);

  cleanups.push(store.close);
  await expect(bootstrapOwner(path, input)).rejects.toThrow();
  await expect(openOwnedStore(path)).rejects.toThrow();
});

it('does not create a database at startup, and rejects unsafe storage permissions', async () => {
  const path = await profile();

  await expect(openOwnedStore(path)).rejects.toThrow('Run local owner setup');
  await bootstrapOwner(path, input);
  await chmod(path.database, 0o644);
  await expect(openOwnedStore(path)).rejects.toThrow('private');
});

it('rejects malformed local credentials before opening the database', async () => {
  const path = await profile();

  for (const value of [
    { ...input, password: '' },
    { ...input, username: 'bad/user' },
    { ...input, name: '\nsecret' },
    { ...input, email: 'not-email' },
  ]) {
    await expect(bootstrapOwner(path, value)).rejects.toThrow('Provide a valid username');
  }

  await expect(lstat(path.database)).rejects.toThrow();
});

it('persists sessions through a clean close/reopen without returning their tokens as principal data', async () => {
  const path = await profile();
  const owner = await bootstrapOwner(path, input);
  const first = await openOwnedStore(path);

  const response = await (
    await openProfileAuthentication(first, path.origin)
  ).signIn(new Headers({ origin: path.origin }), input);

  const cookie = response.headers.getSetCookie()[0]?.split(';')[0];

  expect(cookie).toBeString();
  await first.close();

  const next = await openOwnedStore(path);

  cleanups.push(next.close);

  const session = await (
    await openProfileAuthentication(next, path.origin)
  ).session(new Headers({ cookie }));

  expect(session?.owner).toEqual(owner);
  expect(session).toEqual({ owner, sessionId: expect.any(String), authSource: 'password' });
});

it('denies an extra account both at session creation and when an already-signed cookie exists', async () => {
  const fixture = await createAuthFixture();

  cleanups.push(fixture.close);

  const db = fixture.store.db;
  const credential = db.select().from(account).get();

  if (!credential) throw new Error('Missing fixture credential.');

  db.insert(user)
    .values({
      id: 'extra-account',
      name: 'Extra',
      email: 'extra@example.invalid',
      emailVerified: false,
      createdAt: new Date(),
      updatedAt: new Date(),
      username: 'extra.owner',
    })
    .run();
  db.insert(account)
    .values({
      ...credential,
      id: 'extra-credential',
      userId: 'extra-account',
      accountId: 'extra-account',
    })
    .run();

  const headers = new Headers({ origin: 'http://127.0.0.1:4310' });

  const denied = await fixture.auth.signIn(headers, {
    username: 'extra.owner',
    password: fixture.credentials.password,
  });

  expect(denied.ok).toBe(false);

  const secret = db.select().from(secrets).where(eq(secrets.name, 'betterAuth')).get()?.value;

  if (!secret) throw new Error('Missing fixture secret.');

  const alternate = createAuthEngine({
    store: fixture.store,
    origin: 'http://127.0.0.1:4310',
    secret,
    ownerId: 'extra-account',
  });

  const response = await alternate.signInPassword(headers, {
    username: 'extra.owner',
    password: fixture.credentials.password,
  });

  expect(response.ok).toBe(true);

  const cookie = response.headers.getSetCookie()[0]?.split(';')[0];

  expect(await fixture.auth.session(new Headers({ cookie }))).toBeNull();
});

it('rejects hardlinked databases and locks ancestor aliases by their canonical profile identity', async () => {
  const path = await profile();

  await bootstrapOwner(path, input);

  const alias = await mkdtemp(join(tmpdir(), 'visor-profile-alias-'));

  cleanups.push(() => rm(alias, { recursive: true, force: true }));
  await symlink(dirname(dirname(path.database)), join(alias, 'parent'));

  const aliasedDatabase = join(
    alias,
    'parent',
    basename(dirname(path.database)),
    basename(path.database),
  );

  const store = await openOwnedStore(path);

  await expect(openOwnedStore({ database: aliasedDatabase })).rejects.toThrow();
  await store.close();
  await link(path.database, join(alias, 'hardlink.sqlite'));
  await expect(openOwnedStore(path)).rejects.toThrow('singly linked');
});

it('refuses unsafe existing SQLite sidecars before SQLite opens them', async () => {
  const path = await profile();

  await bootstrapOwner(path, input);
  await writeFile(`${path.database}-wal`, 'fixture sidecar', { mode: 0o600 });
  await chmod(`${path.database}-wal`, 0o644);
  await expect(openOwnedStore(path)).rejects.toThrow('private');
});

it('validates the complete seed before creating any owner or profile database', async () => {
  const path = await profile();

  await expect(bootstrapOwner(path, input, { ...defaultSettings(), port: 0 })).rejects.toThrow(
    'Invalid application setting',
  );
  await expect(lstat(path.database)).rejects.toThrow();
});
