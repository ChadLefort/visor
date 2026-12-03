import { afterEach, expect, test } from 'bun:test';
import { chmod, copyFile, mkdtemp, rename, rm, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { EMPTY_OIDC_STATUS } from '@visor/shared/auth/oidc';

import { hashKey } from '~/server/auth/key-hash';

import { prepareDesktopProfile } from './profile';

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-native-profile-'));

  cleanups.push(() => rm(root, { recursive: true, force: true }));

  const platform = {
    identity: async () => ({ uid: process.getuid?.() ?? 0, device: hashKey('fixture Mac') }),
    owner: () => ({ username: 'fixture.owner', name: 'Fixture OS Owner' }),
  };

  const input = { profilePath: root, onCompromised: () => {} };

  return { root, platform, input };
};

test('fresh native preparation defaults off and preserves the exact owner and persisted settings on reopen', async () => {
  const f = await fixture();
  const first = await prepareDesktopProfile(f.input, f.platform);

  cleanups.push(first.close);

  const owner = first.auth.owner;

  expect(first.configuration).toMatchObject({
    host: '127.0.0.1',
    port: 4312,
    origin: 'http://127.0.0.1:4312',
    jiraEnabled: false,
  });

  const snapshot = await first.settings.read();

  await first.settings.update({
    revision: snapshot.revision,
    settings: { ...snapshot.settings, port: 54_321, origin: 'http://127.0.0.1:54321' },
  });
  await first.close();

  const second = await prepareDesktopProfile(f.input, {
    ...f.platform,
    owner: () => ({ username: 'another.owner', name: 'Must Not Replace Owner' }),
  });

  cleanups.push(second.close);
  expect(second.auth.owner).toEqual(owner);
  expect(second.configuration.port).toBe(54_321);
  expect(await second.auth.metadata()).toEqual({
    passwordConfigured: false,
    localTrust: 'enabled',
    authSource: null,
    twoFactorEnabled: false,
    passkeyCount: 0,
    passkeysAvailable: false,
    oidc: EMPTY_OIDC_STATUS,
  });
});

test('missing external proof and copied existing profiles are not silently enrolled', async () => {
  const f = await fixture();
  const first = await prepareDesktopProfile(f.input, f.platform);
  const path = first.store.path;

  await first.close();

  const copy = join(f.root, 'copy.sqlite');

  await copyFile(path, copy);
  await chmod(copy, 0o600);
  await rename(path, join(f.root, 'original.sqlite'));
  await copyFile(copy, path);
  await chmod(path, 0o600);
  await expect(prepareDesktopProfile(f.input, f.platform)).rejects.toThrow(
    'offline device recovery',
  );
  await unlink(join(f.root, 'devices', `${hashKey(path)}.json`));
  let identities = 0;

  await expect(
    prepareDesktopProfile(f.input, {
      ...f.platform,
      identity: async () => {
        identities++;

        return f.platform.identity();
      },
    }),
  ).rejects.toThrow('offline device recovery');
  expect(identities).toBe(0);
});

test('native profile roots must be explicit private user-owned directories', async () => {
  const f = await fixture();

  await expect(
    prepareDesktopProfile({ ...f.input, profilePath: 'relative/profile' }, f.platform),
  ).rejects.toThrow('absolute');
  await chmod(f.root, 0o755);
  await expect(prepareDesktopProfile(f.input, f.platform)).rejects.toThrow('unsafe');
});
