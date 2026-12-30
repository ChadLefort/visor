import { expect, test } from 'bun:test';
import { lstat, mkdir, readdir, readlink, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { backupsDirectory } from '@visor/shared/profile/profile-directories.node';
import { exists } from '@visor/shared/profile/profile-files.node';

import {
  backupDirectory,
  backupNames,
  backupSize,
  createBackup,
  deleteBackup,
  formatBackupLines,
  pruneAll,
  readBackups,
  removeStagedBackups,
  removeUnfinished,
  stagePruneAutomatic,
} from './backups';
import { pretendPlace, put, read, temporaryHome } from './backups.fixture';
import { backupParts, copySize } from './contents';

const listing = async (directory: string) => (await readdir(directory)).sort();

test('a backup holds the profile but its log, locks and sockets, and only what Visor uses of Pi', async () => {
  await using home = await temporaryHome();

  const profile = join(home.path, '.config/visor');
  const agent = join(home.path, '.pi/agent');

  for (const file of ['state.sqlite', 'config.json', 'backend.log', 'backend.log.1']) {
    await put(join(profile, file), file);
  }

  await put(join(profile, 'credentials/tls/key.pem'), 'key');
  await put(join(profile, 'state.sqlite.owner.lock'), '');
  await mkdir(join(profile, 'runtime'));

  for (const file of ['auth.json', 'models.json', 'settings.json', 'sessions/one.jsonl']) {
    await put(join(agent, file), file);
  }

  await put(join(agent, 'npm/node_modules/big.js'), 'package');
  await symlink('/elsewhere/prompts', join(agent, 'prompts'));

  const {
    name,
    folder: directory,
    piLeftOut,
  } = await createBackup(pretendPlace(home.path), 'update', '0.1.0 (abc123def)');

  expect(name).toBe('20261120-090000-abc123def');
  expect(piLeftOut).toBe(false);
  expect(await listing(join(directory, '.config/visor'))).toEqual([
    'config.json',
    'credentials',
    'state.sqlite',
  ]);
  expect(await listing(join(directory, '.pi/agent'))).toEqual([
    'auth.json',
    'models.json',
    'prompts',
    'settings.json',
  ]);
  expect(await readlink(join(directory, '.pi/agent/prompts'))).toBe('/elsewhere/prompts');
  expect(await readBackups(home.path)).toEqual([
    {
      name,
      made: 'update',
      build: '0.1.0 (abc123def)',
      at: expect.any(String),
      size: expect.any(Number),
    },
  ]);
});

// oxlint-disable-next-line visor/comments -- what stat says of a directory differs by filesystem
// More than the kept folders come to, each of which ext4 counts as 4 KB and APFS as next to nothing.
const DEPENDENCY = 200_000;

test('a backup skips node_modules inside chat folders while keeping chat files, nested code, and symlinks', async () => {
  await using home = await temporaryHome();

  const chats = join(home.path, '.config/visor/chats');

  await put(join(chats, 'note.txt'), 'hello');
  await put(join(chats, 'study-app/package.json'), '{"name":"study"}');
  await put(join(chats, 'study-app/src/index.ts'), 'export const x = 1;');
  await put(join(chats, 'study-app/node_modules/pkg/index.js'), 'x'.repeat(DEPENDENCY));
  await put(join(chats, 'study-app/packages/web/src/app.ts'), 'export {};');
  await put(
    join(chats, 'study-app/packages/web/node_modules/dep/index.js'),
    'y'.repeat(DEPENDENCY),
  );
  await symlink('/elsewhere/shared', join(chats, 'study-app/link'));

  const place = pretendPlace(home.path);
  const planned = await copySize(backupParts(place), (part) => part.live);

  expect(planned).toBeLessThan(DEPENDENCY);

  const { folder } = await createBackup(place, 'update', '0.1.0 (abc123def)');
  const copiedChats = join(folder, '.config/visor/chats');

  expect(await listing(copiedChats)).toEqual(['note.txt', 'study-app']);
  expect(await listing(join(copiedChats, 'study-app'))).toEqual([
    'link',
    'package.json',
    'packages',
    'src',
  ]);
  expect(await listing(join(copiedChats, 'study-app/packages/web'))).toEqual(['src']);
  expect(await read(join(copiedChats, 'study-app/src/index.ts'))).toBe('export const x = 1;');
  expect(await readlink(join(copiedChats, 'study-app/link'))).toBe('/elsewhere/shared');
  expect(await exists(join(copiedChats, 'study-app/node_modules'))).toBe(false);
});

test('a Pi directory outside home is left out, and the profile is still backed up', async () => {
  await using home = await temporaryHome();

  await put(join(home.path, '.config/visor/config.json'), '{}');

  const { folder: directory, piLeftOut } = await createBackup(
    { ...pretendPlace(home.path), agent: '/elsewhere/agent' },
    'manual',
  );

  expect(piLeftOut).toBe(true);
  expect(await listing(directory)).toEqual(['.config', 'backup.json']);
});

test('a backup the profile tool made without backup.json lists as manual, from its name', async () => {
  await using home = await temporaryHome();

  const name = '20261121-015217-b0d0d2f33';

  await put(join(backupsDirectory(home.path), name, '.config/visor/a'), 'abc');
  await mkdir(join(backupsDirectory(home.path), '20261121-015217.partial'));
  await mkdir(join(backupsDirectory(home.path), 'replaced-20261121-015217'));
  await writeFile(join(backupsDirectory(home.path), 'state.json'), '{}');

  expect(await readBackups(home.path)).toEqual([
    {
      name,
      made: 'manual',
      build: 'b0d0d2f33',
      at: new Date(2026, 10, 21, 1, 52, 17).toISOString(),
    },
  ]);
  expect(await backupSize(home.path, name)).toBeGreaterThanOrEqual(3);
});

test('a backup with nothing to copy leaves nothing behind, and one during a trial is refused', async () => {
  await using home = await temporaryHome();

  const place = pretendPlace(home.path);

  await expect(createBackup(place, 'manual')).rejects.toThrow('nothing to back up');
  expect(await listing(backupsDirectory(home.path))).toEqual([]);

  await put(join(home.path, '.config/visor/config.json'), '{}');
  await mkdir(join(home.path, '.visor-fresh-user/stash-20261120-080000'), { recursive: true });

  await expect(createBackup(place, 'manual')).rejects.toThrow('fresh-user trial');
});

test('stagePruneAutomatic keeps manual and upgrade backups; pruneAll still keeps upgrade backups', async () => {
  await using home = await temporaryHome();

  await put(join(home.path, '.config/visor/config.json'), '{}');

  const place = pretendPlace(home.path);
  const manual = await createBackup(place, 'manual');
  const upgrade = await createBackup(place, 'upgrade');

  const updates = [
    await createBackup(place, 'update'),
    await createBackup(place, 'update'),
    await createBackup(place, 'update'),
  ];

  const staged = await stagePruneAutomatic(home.path, 2);

  expect(staged).toHaveLength(1);
  await removeStagedBackups(home.path, staged);
  expect(await backupNames(home.path)).toEqual([
    manual.name,
    upgrade.name,
    updates[1]?.name,
    updates[2]?.name,
  ]);
  expect((await formatBackupLines(home.path)).join('\n')).toContain('before data upgrade (kept)');
  expect(await pruneAll(home.path, 1)).toEqual({
    doomed: [manual.name, updates[1]?.name],
    total: 4,
  });
  expect(await backupNames(home.path)).toEqual([upgrade.name, updates[2]?.name]);
});

test('only a backup by its name, inside the backups directory, can be found or deleted', async () => {
  await using home = await temporaryHome();

  await mkdir(join(home.path, 'elsewhere/.config/visor'), { recursive: true });
  await mkdir(join(backupsDirectory(home.path), 'replaced-20261120-080000'), { recursive: true });

  for (const name of ['../elsewhere', '20261120-090000', 'replaced-20261120-080000']) {
    await expect(deleteBackup(home.path, name)).rejects.toThrow('no backup named');
  }

  expect(await exists(join(home.path, 'elsewhere/.config/visor'))).toBe(true);

  await put(join(home.path, '.config/visor/config.json'), '{}');

  const { name } = await createBackup(pretendPlace(home.path), 'manual');

  await backupDirectory(home.path, name);
  await deleteBackup(home.path, name);
  expect(
    await lstat(join(backupsDirectory(home.path), name)).catch(() => undefined),
  ).toBeUndefined();
  expect(await read(join(home.path, '.config/visor/config.json'))).toBe('{}');
});

test('an unfinished copy a crash left is removed, and nothing else in the directory', async () => {
  await using home = await temporaryHome();

  const directory = backupsDirectory(home.path);

  await put(join(directory, '20261120-090000-abc123def.partial/.config/visor/a'), 'a');

  for (const kept of ['20261120-090000', 'replaced-20261120-090000', 'notes.partial']) {
    await mkdir(join(directory, kept), { recursive: true });
  }

  await removeUnfinished(home.path);

  expect(await listing(directory)).toEqual([
    '20261120-090000',
    'notes.partial',
    'replaced-20261120-090000',
  ]);
});
