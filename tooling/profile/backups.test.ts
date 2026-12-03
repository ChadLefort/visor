import { expect, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { backupNames } from '@visor/app/src/server/backups/backups';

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

test('prune asks for a count and deletes backups of either kind', async () => {
  await using home = await temporaryDirectory();

  await withConfig(home.path);

  const { profile } = pretendProfile(home.path);
  const names = [await backup(profile), await backup(profile)];

  await expect(prune(profile, 0)).rejects.toThrow('prune --keep N');
  expect(await prune(profile, 1)).toEqual([names[0]]);
  expect(await backupNames(home.path)).toEqual([names[1]]);
});
