import { afterEach, expect, it } from 'bun:test';
import { copyFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { hashKey } from '~/server/auth/key-hash';

import { createLocalFixture } from '../local.fixture';
import { trustsThisDevice } from './device-trust';
import { enrollExistingLocalOwner } from './offline-enrollment';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const open = async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  return f;
};

it('trusts the profile where its key was made, with the backend running or stopped', async () => {
  const f = await open();

  expect(await trustsThisDevice(f.store.path, f.device)).toBe(true);
  await f.store.close();
  expect(await trustsThisDevice(f.store.path, f.device)).toBe(true);
});

it('asks again for a profile copied with its key to a machine with the same paths, until it enrolls', async () => {
  const f = await open();

  await f.store.close();

  const uid = process.getuid?.() ?? 0;

  const other = {
    credential: f.device.credential,
    identity: async () => ({ uid, device: hashKey('another fixture machine') }),
  };

  expect(await trustsThisDevice(f.store.path, other)).toBe(false);

  await enrollExistingLocalOwner({
    database: f.database,
    device: other,
    backup: join(f.root, 'archive/before.sqlite'),
    authorize: async () => true,
  });

  expect(await trustsThisDevice(f.store.path, other)).toBe(true);
  expect(await trustsThisDevice(f.store.path, f.device)).toBe(false);
});

it('trusts nothing without a key, with sign-in from this computer off, or from a file it cannot read', async () => {
  const f = await open();
  const kept = join(f.root, 'kept/device.json');

  await mkdir(dirname(kept), { mode: 0o700 });
  await copyFile(f.device.credential, kept);

  const { headers } = await f.login();

  await f.auth.revokeLocalTrust(headers);
  expect(await trustsThisDevice(f.store.path, f.device)).toBe(false);
  expect(await trustsThisDevice(f.store.path, { ...f.device, credential: kept })).toBe(false);
  expect(await trustsThisDevice(join(f.root, 'missing.sqlite'), f.device)).toBe(false);
});
