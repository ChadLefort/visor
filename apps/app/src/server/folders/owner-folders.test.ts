import { afterEach, expect, test } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkOwnerFolder, folderLabel, suggestFolders } from './owner-folders';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) {
    await chmod(join(root, 'locked'), 0o755).catch(() => undefined);
    await rm(root, { recursive: true, force: true });
  }
});

// A home with a homelab, a plain notes folder, secrets, Visor's profile and a few links.
const ownerHome = async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'visor-owner-home-')));
  const rules = { home, profile: join(home, '.config', 'visor') };

  roots.push(home);

  for (const folder of ['homelab/.git', 'notes', '.ssh', '.config/visor', 'Library/Keychains'])
    await mkdir(join(home, folder), { recursive: true });

  await writeFile(join(home, 'notes', 'todo.md'), 'todo\n');
  await symlink(join(home, '.ssh'), join(home, 'keys'));
  await symlink('/etc', join(home, 'system'));
  await symlink(join(home, 'homelab'), join(home, 'lab'));

  return { home, rules };
};

test('lets the owner choose a repository or a plain folder in their home, by its real path', async () => {
  const { home, rules } = await ownerHome();

  expect(await checkOwnerFolder(join(home, 'homelab'), rules)).toBe(join(home, 'homelab'));
  expect(await checkOwnerFolder('~/notes', rules)).toBe(join(home, 'notes'));
  // A link to an allowed folder is that folder.
  expect(await checkOwnerFolder('~/lab', rules)).toBe(join(home, 'homelab'));
});

test('labels a folder under home from ~/, as its suggestions read, and any other by its path', async () => {
  const { home, rules } = await ownerHome();

  expect(await folderLabel(join(home, 'homelab'), rules)).toBe('~/homelab');
  expect(await folderLabel('/srv/shared', rules)).toBe('/srv/shared');
});

test.each([
  ['~', 'is too broad'],
  ['/', 'is too broad'],
  [join(tmpdir(), '..'), 'is too broad'],
  ['~/.ssh', 'Hidden folders'],
  ['~/.config/visor', "Visor's own data folder"],
  ['~/.config', 'is too broad'],
  ['~/Library/Keychains', 'Hidden folders'],
  // Links are followed first, so they can't lead into a refused folder.
  ['~/keys', 'Hidden folders'],
  ['~/system', "not one of the system's"],
  ['/usr/bin', "not one of the system's"],
  ['/etc', "not one of the system's"],
  ['~/missing', "doesn't exist"],
  ['~/notes/todo.md', "isn't a folder"],
  ['notes', 'full path'],
])('refuses %s', async (path, reason) => {
  const { rules } = await ownerHome();

  await expect(checkOwnerFolder(path, rules)).rejects.toThrow(reason);
});

// A chat's folder and a project's follow the same rules, so the refusal fits either.
test.each(['~', '~/.ssh', '~/.config/visor', '/etc'])(
  'refuses %s in words that fit a chat or a project',
  async (path) => {
    const { rules } = await ownerHome();
    const error = await checkOwnerFolder(path, rules).catch((cause: unknown) => cause);

    expect(error).toBeInstanceOf(Error);
    expect(String(error)).not.toMatch(/\bchat\b|inside your home folder/);
  },
);

test("refuses Visor's data folder wherever it lives, and anything holding it", async () => {
  const { home } = await ownerHome();
  const profile = join(home, 'visor-data');
  const rules = { home, profile };

  await mkdir(join(profile, 'chats'), { recursive: true });

  await expect(checkOwnerFolder(profile, rules)).rejects.toThrow("Visor's own data folder");
  await expect(checkOwnerFolder(join(profile, 'chats'), rules)).rejects.toThrow(
    "Visor's own data folder",
  );
});

test('a name that starts with two dots is still inside its folder', async () => {
  const { home } = await ownerHome();
  const rules = { home, profile: join(home, 'work', '..data') };

  await mkdir(join(home, '..private'), { recursive: true });
  await mkdir(rules.profile, { recursive: true });

  await expect(checkOwnerFolder('~/..private', rules)).rejects.toThrow('Hidden folders');
  await expect(checkOwnerFolder('~/work', rules)).rejects.toThrow('is too broad');
});

test.skipIf(process.getuid?.() === 0)("refuses a folder Visor can't read", async () => {
  const { home, rules } = await ownerHome();

  await mkdir(join(home, 'locked'));
  await chmod(join(home, 'locked'), 0o000);

  await expect(checkOwnerFolder('~/locked', rules)).rejects.toThrow("can't read");
});

test('suggests folders under home as the owner types, leaving out hidden and refused ones', async () => {
  const { home, rules } = await ownerHome();

  expect((await suggestFolders('', rules)).map(({ label }) => label)).toEqual([
    '~/homelab',
    '~/notes',
  ]);
  expect(await suggestFolders('~/HOME', rules)).toEqual([
    { path: join(home, 'homelab'), label: '~/homelab' },
  ]);
  expect(await suggestFolders('~/.ssh/', rules)).toEqual([]);
  expect(await suggestFolders('/usr/', rules)).toEqual([]);
});
