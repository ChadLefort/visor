import { expect, test } from 'bun:test';
import { chmod, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { backupNames } from '../../apps/app/src/server/backups/backups';
import { backupsFolder, exists } from '../../apps/app/src/server/backups/folders';
import { backup, listBackups, prune, restoreBackup } from './backups';
import { pretendProfile, recordingVisor, temporaryFolder } from './profile.fixture';

const put = async (path: string, text: string) => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};

const read = (path: string) => readFile(path, 'utf8');

test('backs up with Visor stopped, lists it and restores it, keeping what it replaced', async () => {
  await using home = await temporaryFolder();

  const database = join(home.path, '.config/visor/state.sqlite');
  const auth = join(home.path, '.pi/agent/auth.json');

  await put(database, 'before');
  await put(auth, 'before');
  await chmod(auth, 0o600);

  const { calls, visor } = recordingVisor('abc123def');
  const { profile, lines } = pretendProfile(home.path, { visor });
  const name = await backup(profile);

  expect(name).toEndWith('-abc123def');
  expect(calls).toEqual(['stop', 'start']);

  const saved = join(backupsFolder(home.path), name);

  expect(await read(join(saved, '.config/visor/state.sqlite'))).toBe('before');
  expect((await stat(join(saved, '.pi/agent/auth.json'))).mode & 0o777).toBe(0o600);

  await listBackups(profile);

  expect(lines.some((line) => line.includes(name) && / \d+ B$/.test(line))).toBe(true);

  await put(database, 'after');
  await restoreBackup(profile, name);

  expect(await read(database)).toBe('before');
  expect(calls).toEqual(['stop', 'start', 'stop', 'start']);

  const replaced = (await readdir(backupsFolder(home.path))).find((entry) =>
    entry.startsWith('replaced-'),
  );

  expect(
    await read(join(backupsFolder(home.path), replaced ?? '', '.config/visor/state.sqlite')),
  ).toBe('after');
  expect(await read(join(saved, '.config/visor/state.sqlite'))).toBe('before');
});

test('a backup that fails still starts Visor again and lists nothing', async () => {
  await using home = await temporaryFolder();

  const locked = join(home.path, '.config/visor/locked');

  await put(locked, 'secret');
  await chmod(locked, 0);

  const { calls, visor } = recordingVisor();
  const { profile } = pretendProfile(home.path, { visor });

  try {
    await expect(backup(profile)).rejects.toThrow('Copying');
  } finally {
    await chmod(locked, 0o600);
  }

  expect(calls).toEqual(['stop', 'start']);
  expect(await backupNames(home.path)).toEqual([]);
});

test('prune keeps the newest backups and nothing else is touched', async () => {
  await using home = await temporaryFolder();

  await put(join(home.path, '.config/visor/config.json'), '{}');

  const { profile } = pretendProfile(home.path);
  const names = [await backup(profile), await backup(profile), await backup(profile)];

  await mkdir(join(backupsFolder(home.path), 'replaced-20261120-080000'));
  await mkdir(join(backupsFolder(home.path), '20261120-080000.partial'));

  await expect(prune(profile, 0)).rejects.toThrow('at least 1');
  expect(await prune(profile, 1)).toEqual(names.slice(0, 2));
  expect((await readdir(backupsFolder(home.path))).sort()).toEqual(
    ['20261120-080000.partial', names[2], 'replaced-20261120-080000'].sort(),
  );
});

test('restore takes only a backup by its name', async () => {
  await using home = await temporaryFolder();

  const { calls, visor } = recordingVisor();
  const { profile } = pretendProfile(home.path, { visor });

  await mkdir(join(home.path, 'elsewhere/.config/visor'), { recursive: true });

  await expect(restoreBackup(profile, '../elsewhere')).rejects.toThrow('no backup named');
  await expect(restoreBackup(profile, '20261120-090000')).rejects.toThrow('no backup named');
  expect(calls).toEqual([]);
  expect(await exists(join(home.path, '.config/visor'))).toBe(false);
});
