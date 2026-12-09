import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { chmod, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import lockfile from 'proper-lockfile';

import { readStartupError, writeStartupError } from '~/server/local-backend/startup-error';

import { createBackup } from './backups';
import { pretendPlace, put, read, temporaryHome } from './backups.fixture';
import { OfflineBackupCliError, runOfflineBackupCli } from './offline-cli';
import { readState, writeState } from './state';

afterEach(() => setSystemTime());

test('lists backups offline including pre-upgrade labels', async () => {
  await using home = await temporaryHome();

  await put(join(home.path, '.config/visor/config.json'), '{}');

  const upgrade = await createBackup(pretendPlace(home.path), 'upgrade', '0.1.0 (aaaaaaa)');
  const lines: string[] = [];

  await runOfflineBackupCli(['backups'], { home: home.path, log: (line) => lines.push(line) });

  const output = lines.join('\n');

  expect(output).toContain(upgrade.name);
  expect(output).toContain('before data upgrade (kept)');
});

test('restores a backup offline while the backend is stopped and clears stale warnings and refusals', async () => {
  await using home = await temporaryHome();

  const root = join(home.path, '.config/visor');
  const config = join(root, 'config.json');

  await put(config, 'before');
  await chmod(root, 0o700);

  const place = pretendPlace(home.path);
  const backup = await createBackup(place, 'upgrade', '0.1.0 (aaaaaaa)');

  await put(config, 'after');
  await writeState(home.path, {
    build: '0.2.0 (bbbbbbb)',
    pinnedUpgrade: { name: backup.name, build: '0.2.0 (bbbbbbb)' },
    missedUpgradeBackup: {
      action: 'backup',
      outcome: 'skipped',
      at: new Date(2026, 10, 21, 9, 0, 0).toISOString(),
      message: 'Under 1 GB of disk is free.',
    },
  });
  await writeStartupError(root, {
    code: 'newer-storage',
    message: 'This data was upgraded by a newer Visor.',
    detail: 'Install that version.',
  });

  const lines: string[] = [];

  setSystemTime(new Date(2026, 10, 20, 9, 0, 5));
  await runOfflineBackupCli(['restore', backup.name], {
    home: home.path,
    agent: async () => place.agent,
    log: (line) => lines.push(line),
  });

  expect(await read(config)).toBe('before');
  expect(readState(home.path).missedUpgradeBackup).toBeUndefined();
  expect(readState(home.path).pinnedUpgrade).toBeUndefined();
  expect(await readStartupError(root, 0)).toBeUndefined();
  expect(existsSync(join(root, 'state.sqlite.lock'))).toBe(false);
  expect(lines.at(-1)).toContain(`== restored ${backup.name}.`);

  await rm(config);
  setSystemTime(new Date(2026, 10, 20, 9, 0, 10));
  await runOfflineBackupCli(['restore', backup.name], {
    home: home.path,
    agent: async () => place.agent,
    log: () => {},
  });
  expect(await read(config)).toBe('before');
});

test('refuses offline restore while the backend holds the profile lock or arguments are invalid', async () => {
  await using home = await temporaryHome();

  const root = join(home.path, '.config/visor');
  const database = join(root, 'state.sqlite');

  await put(database, 'before');
  await chmod(root, 0o700);

  const place = pretendPlace(home.path);
  const backup = await createBackup(place, 'upgrade');

  await put(database, 'after');

  const release = await lockfile.lock(database, { realpath: false });

  try {
    await expect(
      runOfflineBackupCli(['restore', backup.name], {
        home: home.path,
        agent: async () => place.agent,
      }),
    ).rejects.toThrow('Stop the Visor backend before restoring a backup.');
  } finally {
    await release();
  }

  expect(await read(database)).toBe('after');
  await mkdir(join(home.path, '.visor-fresh-user/stash-20261120-080000'), { recursive: true });
  await expect(
    runOfflineBackupCli(['restore', backup.name], {
      home: home.path,
      agent: async () => place.agent,
    }),
  ).rejects.toBeInstanceOf(OfflineBackupCliError);

  await expect(runOfflineBackupCli(['restore'], { home: home.path })).rejects.toBeInstanceOf(
    OfflineBackupCliError,
  );
  await expect(
    runOfflineBackupCli(['backups', 'extra'], { home: home.path }),
  ).rejects.toBeInstanceOf(OfflineBackupCliError);
});
