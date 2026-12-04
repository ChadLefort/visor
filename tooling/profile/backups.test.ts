import { expect, test } from 'bun:test';
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { backupNames, createBackup } from '@visor/app/src/server/backups/backups';
import { readState, writeState } from '@visor/app/src/server/backups/state';
import {
  readStartupError,
  writeStartupError,
} from '@visor/app/src/server/local-backend/startup-error';

import { backup, prune, restoreBackup } from './backups';
import { pretendProfile, recordingVisor, temporaryDirectory } from './profile.fixture';

const config = (home: string) => join(home, '.config/visor/config.json');

const withConfig = async (home: string) => {
  await mkdir(join(home, '.config/visor'), { recursive: true });
  await writeFile(config(home), '{}');
};

test('a backup and a restore each stop Visor and start it again', async () => {
  await using home = await temporaryDirectory();

  await withConfig(home.path);

  const { calls, visor } = recordingVisor('abc123def');
  const { profile } = pretendProfile(home.path, { visor });
  const name = await backup(profile);

  expect(name).toEndWith('-abc123def');
  await restoreBackup(profile, name);
  expect(calls).toEqual(['stop', 'start', 'stop', 'start']);
});

test('a backup that fails still starts Visor again', async () => {
  await using home = await temporaryDirectory();

  const { calls, visor } = recordingVisor();

  await expect(backup(pretendProfile(home.path, { visor }).profile)).rejects.toThrow(
    'nothing to back up',
  );
  expect(calls).toEqual(['stop', 'start']);
});

test('restore checks the name before stopping anything', async () => {
  await using home = await temporaryDirectory();

  const { calls, visor } = recordingVisor();
  const { profile } = pretendProfile(home.path, { visor });

  await expect(restoreBackup(profile, '../elsewhere')).rejects.toThrow('no backup named');
  expect(calls).toEqual([]);
});

test('prune asks for a count and deletes manual backups while keeping upgrade backups', async () => {
  await using home = await temporaryDirectory();

  await withConfig(home.path);

  const { profile } = pretendProfile(home.path);
  const first = await backup(profile);

  const upgrade = await createBackup(
    {
      home: home.path,
      agent: join(home.path, '.pi/agent'),
      platform: profile.platform,
      now: profile.now,
    },
    'upgrade',
  );

  const second = await backup(profile);

  await expect(prune(profile, 0)).rejects.toThrow('prune --keep N');
  expect(await prune(profile, 1)).toEqual([first]);
  expect(await backupNames(home.path)).toEqual([upgrade.name, second]);
});

test('restore works when Visor is already stopped and clears stale warnings and refusals', async () => {
  await using home = await temporaryDirectory();

  const root = join(home.path, '.config/visor');

  await withConfig(home.path);
  await chmod(root, 0o700);
  await writeFile(config(home.path), '{"v":1}');

  const { profile } = pretendProfile(home.path);
  const name = await backup(profile);

  await writeFile(config(home.path), '{"v":2}');
  await writeState(home.path, {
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

  await restoreBackup(profile, name);
  expect(await readFile(config(home.path), 'utf8')).toBe('{"v":1}');
  expect(readState(home.path).missedUpgradeBackup).toBeUndefined();
  expect(await readStartupError(root, 0)).toBeUndefined();
});
