import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { hashKey } from '~/server/auth/key-hash';
import { openOwnedStore } from '~/server/database/owned-store';
import { secrets } from '~/server/database/schema';

import { prepareLocalProfile } from './prepared-profile';

const roots: string[] = [];

afterEach(async () => {
  mock.restore();

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const freshInput = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-profile-'));

  roots.push(root);

  return {
    database: join(root, 'profile/local.sqlite'),
    device: {
      credential: join(root, 'device/key.json'),
      identity: async () => ({
        uid: process.getuid?.() ?? 0,
        device: hashKey('fixture Mac hardware identity'),
      }),
    },
    freshOwner: { username: 'fixture.owner', name: 'Fixture Owner' },
  };
};

test("a profile lets go of its database even when its settings don't close", async () => {
  const input = await freshInput();
  const profile = await prepareLocalProfile(input);
  const closeSettings = profile.settings.close;

  spyOn(profile.settings, 'close').mockImplementation(() => {
    closeSettings();
    throw new Error('The settings did not close.');
  });

  await expect(profile.close()).rejects.toThrow('The settings did not close.');
  await (await prepareLocalProfile(input)).close();
});

test('everyone closing a profile waits for its database, and hears when it did not close', async () => {
  const profile = await prepareLocalProfile(await freshInput());
  const closeStore = profile.store.close;
  const held = Promise.withResolvers<void>();

  spyOn(profile.store, 'close').mockImplementation(async () => {
    await held.promise;
    await closeStore();
    throw new Error('The database did not close.');
  });

  const closing = Promise.allSettled([profile.close(), profile.close()]);

  held.resolve();
  expect((await closing).map(({ status }) => status)).toEqual(['rejected', 'rejected']);
});

test('a first run that failed partway is finished by the next start', async () => {
  const input = await freshInput();
  const identity = spyOn(input.device, 'identity');
  const known = await input.device.identity();

  identity.mockResolvedValueOnce(known).mockRejectedValueOnce(new Error('The disk is full.'));
  await expect(prepareLocalProfile(input)).rejects.toThrow('The disk is full.');

  const profile = await prepareLocalProfile(input);

  expect(profile.metadata.localTrust).toBe('enabled');
  await profile.close();
});

test('an owner setup that stopped before it had an owner is finished by the next start', async () => {
  const input = await freshInput();
  const store = await openOwnedStore({ database: input.database, create: true });

  store.db.insert(secrets).values({ name: 'betterAuth', value: 'left behind' }).run();
  await store.close();

  const profile = await prepareLocalProfile(input);

  expect(profile.metadata.localTrust).toBe('enabled');
  await profile.close();
});

test("starting over keeps the deleted database's device key under another name", async () => {
  const input = await freshInput();
  const { credential } = input.device;

  await (await prepareLocalProfile(input)).close();

  const oldKey = await readFile(credential, 'utf8');

  await rm(dirname(input.database), { recursive: true });

  const profile = await prepareLocalProfile(input);

  expect(profile.metadata.localTrust).toBe('enabled');
  await profile.close();

  const keys = await readdir(dirname(credential));
  const kept = keys.filter((name) => name !== basename(credential));

  expect(kept).toHaveLength(1);
  expect(await readFile(join(dirname(credential), kept[0] ?? ''), 'utf8')).toBe(oldKey);
});

test('a device key goes back to its place when the owner setup fails', async () => {
  const input = await freshInput();
  const { credential } = input.device;

  await (await prepareLocalProfile(input)).close();

  const oldKey = await readFile(credential, 'utf8');

  for (const known of [1, 2]) {
    await rm(dirname(input.database), { recursive: true });

    const mine = await input.device.identity();
    const identity = spyOn(input.device, 'identity');

    for (let call = 0; call < known; call += 1) identity.mockResolvedValueOnce(mine);

    identity.mockRejectedValueOnce(new Error('No device identity.'));
    await expect(prepareLocalProfile(input)).rejects.toThrow('No device identity.');
    identity.mockRestore();
    expect(await readdir(dirname(credential))).toEqual([basename(credential)]);
    expect(await readFile(credential, 'utf8')).toBe(oldKey);
  }
});

test('owner setup never moves a device key that is a symlink or behind one', async () => {
  const input = await freshInput();
  const root = dirname(dirname(input.database));
  const real = join(root, 'real');

  await mkdir(real, { mode: 0o700 });
  await writeFile(join(real, 'key.json'), 'private', { mode: 0o600 });
  await symlink(real, join(root, 'device'));
  await expect(prepareLocalProfile(input)).rejects.toThrow('unsafe');
  expect(await readdir(real)).toEqual(['key.json']);

  await symlink(join(real, 'key.json'), join(real, 'linked.json'));
  input.device.credential = join(real, 'linked.json');
  await expect(prepareLocalProfile(input)).rejects.toThrow('unsafe');
  expect((await readdir(real)).toSorted()).toEqual(['key.json', 'linked.json']);
});
