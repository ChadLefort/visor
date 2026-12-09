import { afterEach, expect, it } from 'bun:test';
import {
  chmod,
  copyFile,
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  realpath,
  rm,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';

import { hashKey } from '~/server/auth/key-hash';
import { openOwnedStore } from '~/server/database/owned-store';
import { account } from '~/server/database/schema';
import { defaultSettings } from '~/server/settings/settings';

import { createLocalFixture } from '../local.fixture';
import { openProfileAuthentication } from '../service';
import { parseLocalOwnerArguments } from './local-owner-arguments';
import { enrollExistingLocalOwner } from './offline-enrollment';
import { prepareLocalProfile } from './prepared-profile';
import { sharedDeviceCredential } from './shared-profile';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const root = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-offline-profile-'));

  cleanups.push(() => rm(directory, { recursive: true, force: true }));

  return directory;
};

const uid = process.getuid?.() ?? 0;

it('prepares a fresh exact-origin native profile before any binding with integrations off', async () => {
  const directory = await root();
  const database = join(directory, 'profile/local.sqlite');

  const device = {
    credential: join(directory, 'device/key.json'),
    identity: async () => ({ uid, device: hashKey('fresh fixture Mac') }),
  };

  const profile = await prepareLocalProfile({
    database,
    device,
    freshOwner: { username: 'Fixture.OSOwner', name: 'Fixture OS Owner' },
  });

  try {
    expect(profile.configuration).toMatchObject({
      origin: 'http://127.0.0.1:3141',
      port: 3141,
      jiraEnabled: false,
    });
    expect(profile.auth.owner.username).toBe('fixture.osowner');
    expect(profile.store.db.select().from(account).all()).toEqual([]);
    expect((await profile.auth.metadata()).passwordConfigured).toBe(false);

    const claim = await profile.auth.issuePrivateClaim();

    expect((await profile.auth.redeemPrivateClaim(claim.claim)).status).toBe(200);
  } finally {
    await profile.close();
  }
});

it('rejects a passwordless LAN seed before creating any profile or device directory', async () => {
  const directory = await root();
  const database = join(directory, 'uncreated/profile.sqlite');

  const device = {
    credential: join(directory, 'uncreated-device/key.json'),
    identity: async () => ({ uid, device: hashKey('fixture Mac') }),
  };

  await expect(
    prepareLocalProfile({
      database,
      device,
      freshOwner: { username: 'fixture.owner', name: 'Fixture Owner' },
      initialSettings: {
        ...defaultSettings(),
        host: '0.0.0.0',
        origin: 'http://visor.example.invalid:4310',
      },
    }),
  ).rejects.toThrow('passwordless owner');
  await expect(lstat(join(directory, 'uncreated'))).rejects.toThrow();
  await expect(lstat(join(directory, 'uncreated-device'))).rejects.toThrow();
});

it('only recovers a copied profile through explicit offline enrollment, with a new device key and revoked old sessions', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const old = await f.login();

  await f.store.close();

  const directory = await root();
  const database = join(directory, 'copy.sqlite');

  await copyFile(f.database, database);
  await chmod(database, 0o600);
  await copyFile(join(dirname(f.database), 'config.json'), join(directory, 'config.json'));

  const device = {
    credential: join(directory, 'device/key.json'),
    identity: async () => ({ uid, device: hashKey('another fixture Mac') }),
  };

  await expect(
    prepareLocalProfile({
      database,
      device,
      freshOwner: { username: 'attacker', name: 'Not A New Owner' },
    }),
  ).rejects.toThrow('offline device recovery');
  await expect(
    enrollExistingLocalOwner({
      database,
      device,
      backup: join(directory, 'backup/declined.sqlite'),
      authorize: async () => false,
    }),
  ).rejects.toThrow('not authorized');
  await enrollExistingLocalOwner({
    database,
    device,
    backup: join(directory, 'backup/enrolled.sqlite'),
    authorize: async () => true,
  });

  const profile = await prepareLocalProfile({ database, device });

  try {
    expect(profile.auth.owner).toEqual(f.owner);
    expect(await profile.auth.session(old.headers)).toBeNull();

    const claim = await profile.auth.issuePrivateClaim();

    expect((await profile.auth.redeemPrivateClaim(claim.claim)).status).toBe(200);
  } finally {
    await profile.close();
  }
});

it('prepares one exact persisted origin without binding and supports explicit re-enrollment of a revoked key', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const local = await f.login();

  await f.auth.revokeLocalTrust(local.headers);
  await f.store.close();

  const enrolled = await enrollExistingLocalOwner({
    database: f.database,
    device: f.device,
    backup: join(f.root, 'archive/recovery.sqlite'),
    authorize: async () => true,
  });

  expect(enrolled.retiredCredential).toBeUndefined();

  const profile = await prepareLocalProfile({ database: f.database, device: f.device });

  try {
    expect(profile.configuration.origin).toBe('http://127.0.0.1:3141');
    expect(profile.configuration.port).toBe(3141);
    expect((await profile.auth.metadata()).localTrust).toBe('enabled');
  } finally {
    await profile.close();
  }

  const rotated = await enrollExistingLocalOwner({
    database: f.database,
    device: f.device,
    backup: join(f.root, 'archive/rotation.sqlite'),
    authorize: async () => true,
  });

  expect(rotated.retiredCredential).toBeDefined();
});

it('cannot resurrect revoked local authority by restoring portable SQLite in place with the same inode', async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const login = await f.login();

  await f.store.close();

  const archive = join(f.root, 'archive/pre-revocation.sqlite');

  await mkdir(join(f.root, 'archive'), { recursive: true });
  await copyFile(f.database, archive);

  const active = await openOwnedStore({ database: f.database });
  const auth = await openProfileAuthentication(active, f.origin, { device: f.device });

  await auth.revokeLocalTrust(login.headers);
  auth.close();
  await active.close();
  await expect(lstat(f.device.credential)).rejects.toThrow();

  const before = await lstat(f.database);
  const destination = await open(f.database, 'r+');

  try {
    await destination.truncate(0);
    await destination.writeFile(await readFile(archive));
    await destination.sync();
  } finally {
    await destination.close();
  }

  expect((await lstat(f.database)).ino).toBe(before.ino);

  const restored = await openOwnedStore({ database: f.database });

  try {
    const recovered = await openProfileAuthentication(restored, f.origin, { device: f.device });

    expect(await recovered.session(login.headers)).toBeNull();
    await expect(recovered.issuePrivateClaim()).rejects.toThrow('not authorized');
  } finally {
    await restored.close();
  }
});

it('offline tools put a device key where startup reads it, for any profile', async () => {
  const home = await root();
  // oxlint-disable-next-line no-restricted-syntax -- Kept only to put HOME back after the test points it at its own directory.
  const previous = process.env.HOME;

  await mkdir(join(home, '.config/visor/credentials'), { recursive: true });

  const shared = await realpath(join(home, '.config/visor'));

  process.env.HOME = home;
  cleanups.push(async () => {
    process.env.HOME = previous;
  });

  for (const database of [join(shared, 'state.sqlite'), join(home, 'elsewhere/state.sqlite')]) {
    const credential = sharedDeviceCredential(database);

    expect(await realpath(dirname(credential))).toBe(join(shared, 'credentials'));
    expect(basename(credential)).toBe(`${hashKey(database)}.json`);
  }
});

it('parses only documented nonsecret offline flags and has a no-access help path', async () => {
  expect(parseLocalOwnerArguments(['--help'])).toBeNull();
  expect(() => parseLocalOwnerArguments(['--password', 'fixture-secret'])).toThrow('Invalid');
  expect(() => parseLocalOwnerArguments(['--profile', '/tmp/f', '--profile', '/tmp/g'])).toThrow(
    'Invalid',
  );

  const home = await root();

  const help = Bun.spawn(
    [
      process.execPath,
      '--no-env-file',
      new URL('./local-owner.ts', import.meta.url).pathname,
      '--help',
    ],
    {
      cwd: home,
      env: {
        PATH: process.env.PATH,
        HOME: home,
        USERPROFILE: home,
        VISOR_DATABASE: join(home, 'must-not-exist.sqlite'),
      },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  );

  expect(await help.exited).toBe(0);
  expect(await new Response(help.stdout).text()).toContain('--backup');
  expect(await new Response(help.stderr).text()).toBe('');
  await expect(lstat(join(home, 'must-not-exist.sqlite'))).rejects.toThrow();
});
