import { expect, test } from 'bun:test';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import lockfile from 'proper-lockfile';

import { backupNames, createBackup, readBackups } from './backups';
import { pretendPlace, put, read, temporaryHome } from './backups.fixture';
import { backupsFolder, exists } from './folders';
import { backUpAtStart, type StartupBackups } from './startup';
import { pendingFile, readState, writePending, writeSettings, writeState } from './state';

const TB = 1024 ** 4;

// A start on `home` at 9:00 on 20 November, with room to spare and nothing else holding it.
const starting = (home: string, overrides: Partial<StartupBackups> = {}): StartupBackups => {
  const place = pretendPlace(home);

  return {
    ...place,
    agent: async () => place.agent,
    build: '0.2.0 (bbbbbbb)',
    profileHeld: async () => false,
    freeBytes: async () => TB,
    ...overrides,
  };
};

const minutesBefore = (minutes: number) =>
  new Date(new Date(2026, 10, 20, 9, 0, 0).getTime() - minutes * 60_000).toISOString();

test('a backup asked for is made once: the request is gone before it runs', async () => {
  await using home = await temporaryHome();

  await put(join(home.path, '.config/visor/config.json'), '{}');
  await writePending(home.path, { action: 'backup', at: minutesBefore(1) });
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingFile(home.path))).toBe(false);
  expect(await readBackups(home.path)).toMatchObject([
    { made: 'manual', build: '0.2.0 (bbbbbbb)' },
  ]);
  expect(readState(home.path)).toMatchObject({ build: '0.2.0 (bbbbbbb)', last: { ok: true } });
});

test('a restore that fails is recorded and never asked again; an old request is dropped', async () => {
  await using home = await temporaryHome();

  await writePending(home.path, {
    action: 'restore',
    name: '20261101-080000',
    at: minutesBefore(2),
  });
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingFile(home.path))).toBe(false);
  expect(readState(home.path).last).toMatchObject({
    action: 'restore',
    ok: false,
    message: expect.stringContaining('no backup named'),
  });

  await put(join(home.path, '.config/visor/config.json'), '{}');
  await writePending(home.path, { action: 'backup', at: minutesBefore(11) });
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingFile(home.path))).toBe(false);
  expect(await backupNames(home.path)).toEqual([]);
});

test('a restore asked for puts the backup back, unless another Visor holds the profile', async () => {
  await using home = await temporaryHome();

  const config = join(home.path, '.config/visor/config.json');

  await put(config, 'then');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');

  await put(config, 'now');
  await writePending(home.path, { action: 'restore', name, at: minutesBefore(1) });
  await backUpAtStart(starting(home.path, { profileHeld: async () => true }));

  expect(await read(config)).toBe('now');
  expect(readState(home.path).last?.message).toContain('another Visor');

  await writePending(home.path, { action: 'restore', name, at: minutesBefore(1) });
  await backUpAtStart(starting(home.path));

  expect(await read(config)).toBe('then');
  expect(readState(home.path).last).toMatchObject({ action: 'restore', ok: true });
});

test('a new known build backs up first and keeps only the newest automatic backups', async () => {
  await using home = await temporaryHome();

  await put(join(home.path, '.config/visor/config.json'), '{}');
  await writeSettings(home.path, { beforeUpdates: true, keep: 1 });

  const manual = await createBackup(pretendPlace(home.path), 'manual');

  // Unknown builds, the same build or the first start never back up.
  for (const [last, build] of [
    [undefined, '0.1.0 (aaaaaaa)'],
    ['0.1.0 (aaaaaaa)', '0.1.0 (aaaaaaa)'],
    ['from source', '0.1.0 (aaaaaaa)'],
    ['0.1.0 (aaaaaaa)', 'unrecorded'],
  ]) {
    await writeState(home.path, last ? { build: last } : {});
    await backUpAtStart(starting(home.path, { build }));
  }

  expect(await backupNames(home.path)).toEqual([manual.name]);

  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });

  let minute = 0;

  for (const build of ['0.2.0 (bbbbbbb)', '0.3.0 (ccccccc)']) {
    minute += 1;
    await backUpAtStart(
      starting(home.path, { build, now: () => new Date(2026, 10, 20, 9, minute, 0) }),
    );
  }

  const listed = await readBackups(home.path);

  expect(listed.map(({ made, build }) => [made, build])).toEqual([
    ['manual', undefined],
    ['update', '0.3.0 (ccccccc)'],
  ]);
  expect(readState(home.path).build).toBe('0.3.0 (ccccccc)');
});

test('an update with backups off, or too little disk, records why and starts anyway', async () => {
  await using home = await temporaryHome();

  await put(join(home.path, '.config/visor/config.json'), '{}');
  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });
  await writeSettings(home.path, { beforeUpdates: false, keep: 3 });
  await backUpAtStart(starting(home.path));

  expect(await backupNames(home.path)).toEqual([]);
  expect(readState(home.path)).toEqual({ build: '0.2.0 (bbbbbbb)' });

  await writeSettings(home.path, { beforeUpdates: true, keep: 3 });
  await writeState(home.path, { build: '0.1.0 (aaaaaaa)' });
  await backUpAtStart(starting(home.path, { platform: 'linux', freeBytes: async () => 1024 ** 3 }));

  expect(await backupNames(home.path)).toEqual([]);
  expect(readState(home.path)).toMatchObject({
    build: '0.2.0 (bbbbbbb)',
    last: { ok: false, message: expect.stringContaining('under 2 GB') },
  });
});

test('damaged backup files are ignored rather than stopping the start', async () => {
  await using home = await temporaryHome();

  await put(join(backupsFolder(home.path), 'state.json'), 'not json');
  await writeFile(pendingFile(home.path), '{"action":"restore","name":"../../etc","at":"now"}');
  await backUpAtStart(starting(home.path));

  expect(await exists(pendingFile(home.path))).toBe(false);
  expect(readState(home.path)).toEqual({ build: '0.2.0 (bbbbbbb)' });
});

test('the real lock and disk checks run: a held profile waits, a free one is restored', async () => {
  await using home = await temporaryHome();

  const database = join(home.path, '.config/visor/state.sqlite');

  await put(database, 'then');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');
  const real = { profileHeld: undefined, freeBytes: undefined };

  await put(database, 'now');

  const release = await lockfile.lock(database, { realpath: false, stale: 10_000 });

  try {
    await writePending(home.path, { action: 'restore', name, at: minutesBefore(1) });
    await backUpAtStart(starting(home.path, real));
  } finally {
    await release();
  }

  expect(await read(database)).toBe('now');
  expect(readState(home.path).last?.message).toContain('another Visor');

  await writePending(home.path, { action: 'restore', name, at: minutesBefore(1) });
  await backUpAtStart(starting(home.path, real));

  expect(await read(database)).toBe('then');

  await writePending(home.path, { action: 'backup', at: minutesBefore(1) });
  await backUpAtStart(starting(home.path, real));

  expect(readState(home.path).last?.message).toMatch(/^(Backed up|Skipped: under)/);
});
