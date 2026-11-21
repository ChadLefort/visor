import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import lockfile from 'proper-lockfile';

import { exists } from '@/server/files/entries';
import { FROM_SOURCE, UNRECORDED } from '@/server/runtime/build-version';

import { backupNames, createBackup, readBackups } from './backups';
import { pretendPlace, put, read, temporaryHome } from './backups.fixture';
import { backupsFolder } from './place';
import { backUpAtStart, type StartupBackups } from './startup';
import { readPending, readState, writePending, writeSettings, writeState } from './state';

const GB = 1024 ** 3;

// A start on `home` at 9:00 on 20 November, with room to spare and nothing else holding it.
const starting = (home: string, overrides: Partial<StartupBackups> = {}): StartupBackups => {
  const place = pretendPlace(home);

  return {
    home,
    platform: place.platform,
    now: place.now,
    agent: async () => place.agent,
    build: '0.2.0 (bbbbbbb)',
    profileHeld: async () => false,
    freeBytes: async () => 1024 * GB,
    sleep: async () => {},
    ...overrides,
  };
};

const minutesFrom = (minutes: number) =>
  new Date(new Date(2026, 10, 20, 9, 0, 0).getTime() + minutes * 60_000).toISOString();

const pendingPath = (home: string) => join(backupsFolder(home), 'pending.json');

const withProfile = (home: string, text = '{}') =>
  put(join(home, '.config/visor/config.json'), text);

test('a backup asked for is made once: the request is gone before it runs', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingPath(home.path))).toBe(false);
  expect(await readBackups(home.path)).toMatchObject([
    { made: 'manual', build: '0.2.0 (bbbbbbb)' },
  ]);
  expect(readState(home.path)).toMatchObject({
    build: '0.2.0 (bbbbbbb)',
    last: { outcome: 'done' },
  });
});

test('a requested backup stands in for the one before an update', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path));

  expect((await readBackups(home.path)).map(({ made }) => made)).toEqual(['manual']);
  expect(readState(home.path).build).toBe('0.2.0 (bbbbbbb)');
});

test('a failed restore is recorded once; old and future-dated requests are dropped', async () => {
  await using home = await temporaryHome();

  await writePending(home.path, {
    action: 'restore',
    name: '20261101-080000',
    at: minutesFrom(-2),
  });
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingPath(home.path))).toBe(false);
  expect(readState(home.path).last).toMatchObject({
    action: 'restore',
    outcome: 'failed',
    message: expect.stringContaining('no backup named'),
  });

  await withProfile(home.path);

  for (const at of [minutesFrom(-11), minutesFrom(1)]) {
    await writePending(home.path, { action: 'backup', at });
    await backUpAtStart(starting(home.path));

    expect(await exists(pendingPath(home.path))).toBe(false);
  }

  expect(await backupNames(home.path)).toEqual([]);
});

test('a profile let go within the wait is restored', async () => {
  await using home = await temporaryHome();

  const config = join(home.path, '.config/visor/config.json');

  await withProfile(home.path, 'then');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');
  let checks = 0;

  await withProfile(home.path, 'now');
  await writePending(home.path, { action: 'restore', name, at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path, { profileHeld: async () => ++checks < 3 }));

  expect(checks).toBe(3);
  expect(await read(config)).toBe('then');
  expect(readState(home.path).last).toMatchObject({ action: 'restore', outcome: 'done' });
});

test('a profile still held after the wait puts the request back for the next start', async () => {
  await using home = await temporaryHome();

  const database = join(home.path, '.config/visor/state.sqlite');

  await put(database, 'then');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');
  const request = { action: 'restore', name, at: minutesFrom(-1) } as const;

  await put(database, 'now');
  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });
  await writePending(home.path, request);

  // The store's own lock, as a live backend holds it, read through the real check.
  const release = await lockfile.lock(database, { realpath: false });

  try {
    await backUpAtStart(starting(home.path, { profileHeld: undefined }));
  } finally {
    await release();
  }

  expect(await read(database)).toBe('now');
  expect(readPending(home.path, new Date(2026, 10, 20, 9, 0))).toEqual(request);
  // The build waits too, so the backup before this update is tried again.
  expect(readState(home.path)).toMatchObject({
    build: '0.1.0 (aaaaaaa)',
    last: { action: 'restore', outcome: 'skipped' },
  });
});

test('a new known build backs up first and keeps only the newest automatic backups', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writeSettings(home.path, { beforeUpdates: true, keep: 1 });

  const manual = await createBackup(pretendPlace(home.path), 'manual');

  // Unknown builds, the same build or the first start never back up.
  for (const [last, build] of [
    [undefined, '0.1.0 (aaaaaaa)'],
    ['0.1.0 (aaaaaaa)', '0.1.0 (aaaaaaa)'],
    [FROM_SOURCE, '0.1.0 (aaaaaaa)'],
    ['0.1.0 (aaaaaaa)', UNRECORDED],
    // The same commit, described another way, is the same build.
    ['0.1.0 (aaaaaaa)', 'aaaaaaa'],
  ]) {
    await writeState(home.path, last ? { build: last } : {});
    await backUpAtStart(starting(home.path, { build }));
  }

  expect(await backupNames(home.path)).toEqual([manual.name]);

  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });

  let minute = 0;

  // A checkout's bare commit counts as a build too.
  for (const build of ['0.2.0 (bbbbbbb)', 'ccccccccc']) {
    minute += 1;
    await backUpAtStart(
      starting(home.path, { build, now: () => new Date(2026, 10, 20, 9, minute, 0) }),
    );
  }

  expect((await readBackups(home.path)).map(({ made, build }) => [made, build])).toEqual([
    ['manual', undefined],
    ['update', 'ccccccccc'],
  ]);
  expect(readState(home.path).build).toBe('ccccccccc');
});

test('with backups before updates off, a new build is only recorded', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });
  await writeSettings(home.path, { beforeUpdates: false, keep: 3 });
  await backUpAtStart(starting(home.path));

  expect(await backupNames(home.path)).toEqual([]);
  expect(readState(home.path)).toEqual({ build: '0.2.0 (bbbbbbb)' });
});

test('a Mac skips a backup under 1 GB free, whatever it would copy', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path, { platform: 'darwin', freeBytes: async () => GB - 1 }));

  expect(await backupNames(home.path)).toEqual([]);
  expect(readState(home.path).last).toMatchObject({
    outcome: 'skipped',
    message: 'Under 1 GB of disk is free.',
  });
});

test('Linux skips a backup that would leave under 2 GB, measured on the backups volume', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path, 'x'.repeat(1000));

  const measured: string[] = [];

  const start = (free: number) =>
    starting(home.path, {
      platform: 'linux',
      freeBytes: async (folder) => {
        measured.push(folder);

        return free;
      },
    });

  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(start(2 * GB + 999));

  expect(readState(home.path).last).toMatchObject({ outcome: 'skipped' });
  expect(measured).toEqual([backupsFolder(home.path)]);

  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(start(2 * GB + 1000));

  // Past the gate; the copy itself is GNU cp's, which a Mac running this test doesn't have.
  expect(readState(home.path).last?.outcome).not.toBe('skipped');
});

test('a Pi folder outside home is left out, and the result says so', async () => {
  await using home = await temporaryHome();

  await withProfile(home.path);
  await writePending(home.path, { action: 'backup', at: minutesFrom(-1) });
  await backUpAtStart(starting(home.path, { agent: async () => '/elsewhere/agent' }));

  expect(readState(home.path).last).toMatchObject({
    outcome: 'done',
    message: expect.stringContaining("Pi's folder, /elsewhere/agent, is outside your home"),
  });
});

test('damaged backup files are ignored rather than stopping the start', async () => {
  await using home = await temporaryHome();

  await put(join(backupsFolder(home.path), 'state.json'), 'not json');
  await writeFile(pendingPath(home.path), '{"action":"restore","name":"../../etc","at":"now"}');
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingPath(home.path))).toBe(false);
  expect(readState(home.path)).toEqual({ build: '0.2.0 (bbbbbbb)' });
});
