import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkOwnerDirectory, directoryLabel, suggestDirectories } from './owner-directories';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await chmod(join(root, 'locked'), 0o755).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
});

const ownerHome = async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-owner-home-')));
  const rules = { home, profile: join(home, '.config', 'visor') };

  roots.push(home);

  for (const directory of ['homelab/.git', 'notes', '.ssh', '.config/visor', 'Library/Keychains']) {
    await mkdir(join(home, directory), { recursive: true });
  }

  await writeFile(join(home, 'notes', 'todo.md'), 'todo\n');
  await symlink(join(home, '.ssh'), join(home, 'keys'));
  await symlink('/etc', join(home, 'system'));
  await symlink(join(home, 'homelab'), join(home, 'lab'));

  return { home, rules };
};

test('lets the owner choose a repository or a plain directory in their home, by its real path', async () => {
  const { home, rules } = await ownerHome();

  expect(await checkOwnerDirectory(join(home, 'homelab'), rules)).toBe(join(home, 'homelab'));
  expect(await checkOwnerDirectory('~/notes', rules)).toBe(join(home, 'notes'));
  expect(await checkOwnerDirectory('~/lab', rules)).toBe(join(home, 'homelab'));
});

test('labels a directory under home from ~/, as its suggestions read, and any other by its path', async () => {
  const { home, rules } = await ownerHome();

  expect(await directoryLabel(join(home, 'homelab'), rules)).toBe('~/homelab');
  expect(await directoryLabel('/srv/shared', rules)).toBe('/srv/shared');
});

test.each([
  ['~', 'is too broad'],
  ['/', 'is too broad'],
  [join(tmpdir(), '..'), 'is too broad'],
  ['~/.ssh', 'Hidden directories'],
  ['~/.config/visor', "Visor's own data directory"],
  ['~/.config', 'is too broad'],
  ['~/Library/Keychains', 'Hidden directories'],
  // oxlint-disable-next-line visor/comments
  // Links are followed first, so they can't lead into a refused directory.
  ['~/keys', 'Hidden directories'],
  ['~/system', "not one of the system's"],
  ['/usr/bin', "not one of the system's"],
  ['/etc', "not one of the system's"],
  ['~/missing', "doesn't exist"],
  ['~/notes/todo.md', "isn't a directory"],
  ['notes', 'full path'],
])('refuses %s', async (path, reason) => {
  const { rules } = await ownerHome();

  await expect(checkOwnerDirectory(path, rules)).rejects.toThrow(reason);
});

test.each(['~', '~/.ssh', '~/.config/visor', '/etc'])(
  'refuses %s in words that fit a chat or a project',
  async (path) => {
    const { rules } = await ownerHome();
    const error = await checkOwnerDirectory(path, rules).catch((error: unknown) => error);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toMatch(/\bchat\b|inside your home directory/);
  },
);

test("refuses Visor's data directory wherever it lives, and anything holding it", async () => {
  const { home } = await ownerHome();
  const profile = join(home, 'visor-data');
  const rules = { home, profile };

  await mkdir(join(profile, 'chats'), { recursive: true });

  await expect(checkOwnerDirectory(profile, rules)).rejects.toThrow("Visor's own data directory");
  await expect(checkOwnerDirectory(join(profile, 'chats'), rules)).rejects.toThrow(
    "Visor's own data directory",
  );
});

test('a name that starts with two dots is still inside its directory', async () => {
  const { home } = await ownerHome();
  const rules = { home, profile: join(home, 'work', '..data') };

  await mkdir(join(home, '..private'), { recursive: true });
  await mkdir(rules.profile, { recursive: true });

  await expect(checkOwnerDirectory('~/..private', rules)).rejects.toThrow('Hidden directories');
  await expect(checkOwnerDirectory('~/work', rules)).rejects.toThrow('is too broad');
});

test.skipIf(process.getuid?.() === 0)("refuses a directory Visor can't read", async () => {
  const { home, rules } = await ownerHome();

  await mkdir(join(home, 'locked'));
  await chmod(join(home, 'locked'), 0o000);

  await expect(checkOwnerDirectory('~/locked', rules)).rejects.toThrow("can't read");
});

test('suggests directories under home as the owner types, leaving out hidden and refused ones', async () => {
  const { home, rules } = await ownerHome();

  expect((await suggestDirectories('', rules)).map(({ label }) => label)).toEqual([
    '~/homelab',
    '~/notes',
  ]);
  expect(await suggestDirectories('~/HOME', rules)).toEqual([
    { path: join(home, 'homelab'), label: '~/homelab' },
  ]);
  expect(await suggestDirectories('~/.ssh/', rules)).toEqual([]);
  expect(await suggestDirectories('/usr/', rules)).toEqual([]);
});
