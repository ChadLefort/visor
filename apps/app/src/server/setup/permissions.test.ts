import { Database } from 'bun:sqlite';
import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkPermissions } from './permissions';

const homes: string[] = [];

afterEach(async () => {
  for (const home of homes.splice(0)) await rm(home, { recursive: true, force: true });
});

const newHome = async () => {
  const home = await mkdtemp(join(tmpdir(), 'pi-permissions-'));

  homes.push(home);

  return home;
};

const database = async (home: string, rows: [string, string, number][]) => {
  const tcc = join(home, 'Library/Application Support/com.apple.TCC');

  await mkdir(tcc, { recursive: true });

  const db = new Database(join(tcc, 'TCC.db'));

  db.run('CREATE TABLE access (service TEXT, client TEXT, auth_value INTEGER)');

  for (const row of rows) db.run('INSERT INTO access VALUES (?, ?, ?)', row);

  db.close();
};

const check = (home: string, localNetwork = async (): Promise<boolean | undefined> => undefined) =>
  checkPermissions({
    platform: 'darwin',
    accessibility: () => undefined,
    screenRecording: () => undefined,
    home,
    systemDatabase: join(home, 'no-system-database'),
    localNetwork,
  });

test('without Full Disk Access, App Management stays unknown', async () => {
  expect(await check(await newHome())).toEqual([
    { permission: 'app-management' },
    { permission: 'local-network' },
    { permission: 'full-disk' },
    { permission: 'accessibility' },
    { permission: 'screen-recording' },
  ]);
});

test('with Full Disk Access, the permission database answers for App Management', async () => {
  const service = 'kTCCServiceSystemPolicyAppBundles';
  const on = await newHome();

  await database(on, [[service, 'dev.visor.desktop', 2]]);
  expect(await check(on)).toEqual([
    { permission: 'app-management', granted: true },
    { permission: 'local-network' },
    { permission: 'full-disk', granted: true },
    { permission: 'accessibility' },
    { permission: 'screen-recording' },
  ]);

  const off = await newHome();

  await database(off, [
    [service, 'dev.visor.desktop', 0],
    [service, 'com.example.other', 2],
  ]);
  expect((await check(off))[0]).toEqual({ permission: 'app-management', granted: false });

  const missing = await newHome();

  await database(missing, [[service, 'com.example.other', 2]]);
  expect((await check(missing))[0]).toEqual({ permission: 'app-management' });
});

test('Local Network reports what the probe found, and other systems have nothing to ask', async () => {
  const home = await newHome();

  expect((await check(home, async () => true))[1]).toEqual({
    permission: 'local-network',
    granted: true,
  });
  expect((await check(home, async () => false))[1]).toEqual({
    permission: 'local-network',
    granted: false,
  });
  expect(await checkPermissions({ platform: 'linux', home })).toEqual([]);
});

test('Accessibility and Screen Recording report the backend probes and never probe on Linux', async () => {
  const home = await newHome();

  for (const granted of [true, false, undefined]) {
    const checks = await checkPermissions({
      platform: 'darwin',
      home,
      localNetwork: async () => undefined,
      accessibility: () => granted,
      screenRecording: () => granted,
    });

    expect(checks).toContainEqual({ permission: 'accessibility', granted });
    expect(checks).toContainEqual({ permission: 'screen-recording', granted });
  }

  const never = () => {
    throw new Error('must not probe');
  };

  expect(
    await checkPermissions({ platform: 'linux', accessibility: never, screenRecording: never }),
  ).toEqual([]);
});
