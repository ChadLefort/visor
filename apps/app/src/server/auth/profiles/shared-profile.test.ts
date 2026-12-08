import { afterEach, expect, test } from 'bun:test';
import { chmod, lstat, mkdtemp, rm, symlink, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { hashKey } from '~/server/auth/key-hash';
import { sharedProfilePaths } from '~/server/database/profile-paths';
import { CONFIG_FILE } from '~/server/settings/machine-settings';

import { prepareSharedProfile } from './shared-profile';

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) {
    await close();
  }
});

const fixture = async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-shared-profile-'));

  cleanups.push(() => rm(home, { recursive: true, force: true }));

  const paths = sharedProfilePaths(home);

  const platform = {
    identity: async () => ({
      uid: process.getuid?.() ?? 0,
      device: hashKey('shared profile fixture'),
    }),
    owner: () => ({ username: 'fixture.owner', name: 'Fixture OS Owner' }),
  };

  return {
    home,
    paths,
    platform,
    open: () => prepareSharedProfile({ root: paths.root }, platform),
  };
};

test('shared paths are portable and fresh settings default to a private, disabled loopback profile on 3141', async () => {
  const f = await fixture();

  expect(f.paths).toEqual({
    root: join(f.home, '.config/visor'),
    database: join(f.home, '.config/visor/state.sqlite'),
    credentials: join(f.home, '.config/visor/credentials'),
    launches: join(f.home, '.config/visor/launches'),
  });

  const profile = await f.open();

  cleanups.push(profile.close);
  expect(profile.configuration).toMatchObject({
    port: 3141,
    origin: 'http://127.0.0.1:3141',
    jiraEnabled: false,
  });

  for (const path of [f.paths.root, f.paths.credentials]) {
    expect((await lstat(path)).mode & 0o777).toBe(0o700);
  }

  for (const path of [f.paths.database, join(f.paths.root, CONFIG_FILE)]) {
    expect((await lstat(path)).mode & 0o777).toBe(0o600);
  }

  const owner = profile.auth.owner;
  const snapshot = await profile.settings.read();

  await profile.settings.update({
    revision: snapshot.revision,
    settings: { ...snapshot.settings, port: 3142 },
  });
  await profile.close();

  const reopened = await f.open();

  cleanups.push(reopened.close);
  expect(reopened.auth.owner).toEqual(owner);
  expect(reopened.configuration.port).toBe(3142);
  expect(await reopened.auth.metadata()).toMatchObject({
    passwordConfigured: false,
    localTrust: 'enabled',
  });
});

test('requires private absolute roots and never follows private credentials symlinks', async () => {
  const f = await fixture();

  await expect(prepareSharedProfile({ root: 'relative' }, f.platform)).rejects.toThrow('absolute');

  const profile = await f.open();

  await profile.close();
  await chmod(f.paths.root, 0o755);
  await expect(f.open()).rejects.toThrow('unsafe');
  await chmod(f.paths.root, 0o700);
  await rm(f.paths.credentials, { recursive: true });
  await symlink(f.home, f.paths.credentials);
  await expect(f.open()).rejects.toThrow('unsafe');
  await unlink(f.paths.credentials);
});
