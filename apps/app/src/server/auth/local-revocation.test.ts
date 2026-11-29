import { afterEach, expect, it } from 'bun:test';
import {
  chmod,
  link,
  lstat,
  open,
  readFile,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';

import { openOwnedStore } from '~/server/database/owned-store';

import { createLocalFixture } from './local.fixture';
import { openProfileAuthentication } from './service';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const password = 'fixture-owner-chosen-password';

const faults = [
  'file-mode',
  'parent-mode',
  'parent-missing',
  'hardlink',
  'symlink',
  'wrong-key',
] as const;

type Fault = (typeof faults)[number];

type LocalFixture = Awaited<ReturnType<typeof createLocalFixture>>;

type FaultFiles = { credential: string; alias: string; original: Buffer };

const injectFault = async (fault: Fault, { credential, alias, original }: FaultFiles) => {
  if (fault === 'file-mode') await chmod(credential, 0o644);

  if (fault === 'parent-mode') await chmod(dirname(credential), 0o755);

  if (fault === 'parent-missing') await rename(dirname(credential), alias);

  if (fault === 'hardlink') await link(credential, alias);

  if (fault === 'symlink') {
    await rename(credential, alias);
    await symlink(alias, credential);
  }

  if (fault === 'wrong-key') {
    await writeFile(
      credential,
      original.toString().replace(/"key":"[A-Za-z0-9_-]{64}"/, `"key":"${'x'.repeat(64)}"`),
    );
  }
};

const undoFault = async (fault: Fault, { credential, alias, original }: FaultFiles) => {
  if (fault === 'file-mode') await chmod(credential, 0o600);

  if (fault === 'parent-mode') await chmod(dirname(credential), 0o700);

  if (fault === 'parent-missing') await rename(alias, dirname(credential));

  if (fault === 'hardlink') await unlink(alias);

  if (fault === 'symlink') {
    await unlink(credential);
    await rename(alias, credential);
  }

  if (fault === 'wrong-key') await writeFile(credential, original);
};

const survivingCredential = (fault: Fault, { credential, alias }: FaultFiles) => {
  if (fault === 'parent-missing') return join(alias, basename(credential));

  if (fault === 'symlink') return alias;

  return credential;
};

const passwordSession = async (f: LocalFixture) => {
  const local = await f.login();

  await f.auth.setPassword(local.headers, password);

  const login = await f.auth.signIn(new Headers({ origin: f.origin }), {
    username: f.owner.username,
    password,
  });

  const headers = f.cookieHeaders(login);

  expect((await f.auth.session(headers))?.authSource).toBe('password');

  return { local, headers };
};

const restoreInPlace = async (database: string, snapshot: Uint8Array) => {
  const before = await lstat(database, { bigint: true });
  const file = await open(database, 'r+');

  try {
    await file.truncate(0);
    await file.writeFile(snapshot);
    await file.sync();
  } finally {
    await file.close();
  }

  expect((await lstat(database, { bigint: true })).ino).toBe(before.ino);
};

const expectRestoredSessions = async (f: LocalFixture, headers: Headers, local: Headers) => {
  const store = await openOwnedStore({ database: f.database });

  try {
    const restored = await openProfileAuthentication(store, f.origin, { device: f.device });

    expect((await restored.session(headers))?.authSource).toBe('password');
    // This authority remains because revocation explicitly refused, never reported success.
    expect((await restored.session(local))?.authSource).toBe('trusted-local');
    restored.close();
  } finally {
    await store.close();
  }
};

for (const fault of faults) {
  it(`refuses false-success password revocation with ${fault}, including same-inode SQLite rollback`, async () => {
    const f = await createLocalFixture();

    cleanup.push(f.close);

    const { local, headers } = await passwordSession(f);
    const snapshot = await f.store.access.run(() => f.store.connection.serialize());
    const original = await readFile(f.device.credential);

    const files = {
      credential: f.device.credential,
      alias: join(f.root, 'credential-alias'),
      original,
    };

    let callbacks = 0;

    const auth = await openProfileAuthentication(f.store, f.origin, {
      device: f.device,
      onLocalRevoked: () => {
        callbacks++;
      },
    });

    await injectFault(fault, files);

    try {
      await expect(auth.revokeLocalTrust(headers)).rejects.toThrow();
      expect(callbacks).toBe(0);
      expect((await auth.session(headers))?.authSource).toBe('password');
      expect((await auth.metadata(headers)).localTrust).not.toBe('disabled');
      expect((await lstat(survivingCredential(fault, files))).isFile()).toBe(true);
    } finally {
      await undoFault(fault, files);
      auth.close();
    }

    await f.store.close();
    await restoreInPlace(f.database, snapshot);
    await expectRestoredSessions(f, headers, local.headers);
  });
}

it('treats an actually missing key as absent, commits revocation and notifies even if its observer fails', async () => {
  const f = await createLocalFixture();

  cleanup.push(f.close);

  const local = await f.login();

  await f.auth.setPassword(local.headers, password);

  const headers = f.cookieHeaders(
    await f.auth.signIn(new Headers({ origin: f.origin }), {
      username: f.owner.username,
      password,
    }),
  );

  await rm(f.device.credential);
  let observed = 0;

  const auth = await openProfileAuthentication(f.store, f.origin, {
    device: f.device,
    onLocalRevoked: () => {
      observed++;
      throw new Error('fixture observer failure');
    },
  });

  await expect(auth.revokeLocalTrust(headers)).rejects.toThrow('fixture observer failure');
  expect(observed).toBe(1);
  expect(await auth.session(local.headers)).toBeNull();
  expect((await auth.session(headers))?.authSource).toBe('password');
  expect((await auth.metadata(headers)).localTrust).toBe('disabled');
  auth.close();
});
