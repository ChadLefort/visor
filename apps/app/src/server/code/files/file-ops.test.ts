import { afterEach, expect, it } from 'bun:test';
import { readFileSync, rmSync } from 'node:fs';
import {
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  createCodeDirectory,
  createCodeFile,
  moveCodeEntry,
  restoreCodeEntry,
  trashCodeEntry,
  trashEmptyEntry,
} from './file-ops';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const close of cleanups.splice(0)) close();
});

const scratch = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-file-ops-'));

  cleanups.push(() => rmSync(root, { recursive: true, force: true }));

  return root;
};

const repository = async () => {
  const root = await scratch();

  await mkdir(join(root, 'src/lib'), { recursive: true });
  await writeFile(join(root, '.gitignore'), '.env\ndist/\n');
  await writeFile(join(root, 'src/app.ts'), 'app\n');
  await writeFile(join(root, 'src/lib/util.ts'), 'util\n');
  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });

  return root;
};

const gone = async (path: string) => (await lstat(path).catch(() => undefined)) === undefined;

it('makes a new empty file with the directories it needs, and never replaces one', async () => {
  const root = await repository();

  expect(await createCodeFile(root, 'src/new/deep/thing.ts')).toMatchObject({
    path: 'src/new/deep/thing.ts',
    text: '',
  });
  expect(await readFile(join(root, 'src/new/deep/thing.ts'), 'utf8')).toBe('');

  await expect(createCodeFile(root, 'src/app.ts')).rejects.toThrow('already there');
  expect(await readFile(join(root, 'src/app.ts'), 'utf8')).toBe('app\n');
});

it.each([
  '../outside.ts',
  '/etc/passwd',
  'src/../../outside.ts',
  '.git/config',
  '.GIT/hooks/pre-commit',
  'a/.git/x',
  '',
])('refuses to make %s', async (path) => {
  const root = await repository();

  await expect(createCodeFile(root, path)).rejects.toThrow('inside this directory');
});

it('won’t make or move anything through a link out of the directory', async () => {
  const root = await repository();
  const outside = await scratch();

  await symlink(outside, join(root, 'out'));

  await expect(createCodeFile(root, 'out/new.ts')).rejects.toThrow('links outside the directory');
  await expect(moveCodeEntry(root, 'src/app.ts', 'out/app.ts')).rejects.toThrow(
    'links outside the directory',
  );
  expect(await gone(join(outside, 'new.ts'))).toBe(true);
  expect(await readFile(join(root, 'src/app.ts'), 'utf8')).toBe('app\n');
});

it('won’t reach into .git through a link to it', async () => {
  const root = await repository();

  await symlink('.git', join(root, 'plain'));

  await expect(createCodeFile(root, 'plain/hooks/pre-commit')).rejects.toThrow(
    'links outside the directory',
  );
  await expect(moveCodeEntry(root, 'src/app.ts', 'plain/hooks/pre-commit')).rejects.toThrow(
    'links outside the directory',
  );
  expect(await gone(join(root, '.git/hooks/pre-commit'))).toBe(true);
});

it('refuses what Git ignores, since the Code view wouldn’t show it', async () => {
  const root = await repository();

  await expect(createCodeFile(root, '.env')).rejects.toThrow('Git ignores');
  await expect(moveCodeEntry(root, 'src/app.ts', '.env')).rejects.toThrow('Git ignores');
  await expect(moveCodeEntry(root, 'src/lib', 'dist')).rejects.toThrow('Git ignores');
  expect(await gone(join(root, '.env'))).toBe(true);

  // oxlint-disable-next-line visor/comments
  // Git won't look past a link, so a way into an ignored directory is checked by where it goes.
  await mkdir(join(root, 'dist'));
  await symlink('dist', join(root, 'alias'));
  await expect(moveCodeEntry(root, 'src/app.ts', 'alias/app.ts')).rejects.toThrow('Git ignores');
  expect(await readFile(join(root, 'src/app.ts'), 'utf8')).toBe('app\n');
});

it('moves a file or directory, making directories on the way, and never replaces anything', async () => {
  const root = await repository();

  await moveCodeEntry(root, 'src/app.ts', 'other/place/main.ts');
  expect(await readFile(join(root, 'other/place/main.ts'), 'utf8')).toBe('app\n');
  expect(await gone(join(root, 'src/app.ts'))).toBe(true);

  await moveCodeEntry(root, 'src/lib', 'other/lib');
  expect(await readFile(join(root, 'other/lib/util.ts'), 'utf8')).toBe('util\n');
  expect(await gone(join(root, 'src/lib'))).toBe(true);

  await writeFile(join(root, 'taken.ts'), 'taken\n');
  await expect(moveCodeEntry(root, 'other/place/main.ts', 'taken.ts')).rejects.toThrow(
    'already there',
  );
  expect(await readFile(join(root, 'taken.ts'), 'utf8')).toBe('taken\n');
  expect(await readFile(join(root, 'other/place/main.ts'), 'utf8')).toBe('app\n');
});

it('won’t move a directory into itself, and moves a link as a link', async () => {
  const root = await repository();

  await expect(moveCodeEntry(root, 'src', 'src/inner/src')).rejects.toThrow('outside');
  expect(await gone(join(root, 'src/inner'))).toBe(true);

  await symlink('src/app.ts', join(root, 'shortcut.ts'));
  await moveCodeEntry(root, 'shortcut.ts', 'renamed.ts');
  expect(await readlink(join(root, 'renamed.ts'))).toBe('src/app.ts');
});

it('sends things to the Trash, and leaves them if it can’t', async () => {
  const root = await repository();
  const dataHome = await scratch();

  await trashCodeEntry(root, 'src/app.ts', dataHome);
  expect(await gone(join(root, 'src/app.ts'))).toBe(true);
  expect(await readFile(join(dataHome, 'Trash/files/app.ts'), 'utf8')).toBe('app\n');

  const blocked = join(dataHome, 'not-a-folder');

  await writeFile(blocked, 'blocked');
  await expect(trashCodeEntry(root, 'src/lib/util.ts', blocked)).rejects.toThrow('still there');
  expect(await readFile(join(root, 'src/lib/util.ts'), 'utf8')).toBe('util\n');
  await expect(trashCodeEntry(root, '../outside', dataHome)).rejects.toThrow(
    'inside this directory',
  );
});

it('follows the freedesktop Trash, giving a second of the same name its own', async () => {
  const dataHome = await scratch();
  const root = await scratch();
  const first = join(root, 'with space.ts');

  await writeFile(first, 'one\n');
  await trashCodeEntry(root, 'with space.ts', dataHome);
  await writeFile(first, 'two\n');
  await trashCodeEntry(root, 'with space.ts', dataHome);

  const trash = join(dataHome, 'Trash');

  expect(await gone(first)).toBe(true);
  expect(readFileSync(join(trash, 'files/with space.ts'), 'utf8')).toBe('one\n');
  expect(readFileSync(join(trash, 'files/with space.ts.2'), 'utf8')).toBe('two\n');

  await writeFile(first, 'three\n');
  await writeFile(join(trash, 'files/with space.ts.3'), 'left behind\n');
  await trashCodeEntry(root, 'with space.ts', dataHome);
  expect(readFileSync(join(trash, 'files/with space.ts.3'), 'utf8')).toBe('left behind\n');
  expect(readFileSync(join(trash, 'files/with space.ts.4'), 'utf8')).toBe('three\n');

  const info = readFileSync(join(trash, 'info/with space.ts.trashinfo'), 'utf8');

  expect(info).toStartWith('[Trash Info]\nPath=');
  expect(info).toContain('with%20space.ts\n');
  expect(info).toMatch(/DeletionDate=\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\n$/);
});

it('makes an empty directory with those it needs, and refuses what a file would be refused', async () => {
  const root = await repository();

  await createCodeDirectory(root, 'src/new/deep');
  expect((await lstat(join(root, 'src/new/deep'))).isDirectory()).toBe(true);

  await expect(createCodeDirectory(root, 'src/new/deep')).rejects.toThrow('already there');
  await expect(createCodeDirectory(root, 'src/app.ts')).rejects.toThrow('already there');
  await expect(createCodeDirectory(root, 'src/app.ts/inner')).rejects.toThrow(
    'inside this directory',
  );
  await expect(createCodeDirectory(root, 'dist')).rejects.toThrow('Git ignores');
  await expect(createCodeDirectory(root, '.git/hooks/x')).rejects.toThrow('inside this directory');
  await expect(createCodeDirectory(root, '../outside')).rejects.toThrow('inside this directory');
  expect(await gone(join(root, 'dist'))).toBe(true);
});

it('moves into an empty directory, and sends one to the Trash', async () => {
  const root = await repository();
  const dataHome = await scratch();

  await createCodeDirectory(root, 'empty');
  await moveCodeEntry(root, 'src/app.ts', 'empty/app.ts');
  expect(await readFile(join(root, 'empty/app.ts'), 'utf8')).toBe('app\n');

  await createCodeDirectory(root, 'other');
  await trashCodeEntry(root, 'other', dataHome);
  expect(await gone(join(root, 'other'))).toBe(true);
  expect((await lstat(join(dataHome, 'Trash/files/other'))).isDirectory()).toBe(true);
});

it('takes back something just made only while it’s still empty', async () => {
  const root = await repository();
  const dataHome = await scratch();

  await createCodeFile(root, 'made.ts');
  await trashEmptyEntry(root, 'made.ts', dataHome);
  expect(await gone(join(root, 'made.ts'))).toBe(true);

  await createCodeDirectory(root, 'folder');
  await trashEmptyEntry(root, 'folder', dataHome);
  expect(await gone(join(root, 'folder'))).toBe(true);

  await expect(trashEmptyEntry(root, 'src/app.ts', dataHome)).rejects.toThrow('isn’t empty');
  await expect(trashEmptyEntry(root, 'src', dataHome)).rejects.toThrow('isn’t empty');
  await expect(trashEmptyEntry(root, 'missing.ts', dataHome)).rejects.toThrow('isn’t empty');
  expect(await gone(join(root, 'folder'))).toBe(true);
});

it('restores from the freedesktop Trash, only to where it came from', async () => {
  const dataHome = await scratch();
  const root = await repository();

  const { restore: name } = await trashCodeEntry(root, 'src/app.ts', dataHome);

  expect(name).toBe('app.ts');
  expect(await gone(join(root, 'src/app.ts'))).toBe(true);

  await expect(restoreCodeEntry(root, 'src/other.ts', 'app.ts', dataHome)).rejects.toThrow(
    'no longer in the Trash',
  );
  await expect(restoreCodeEntry(root, 'src/app.ts', '../../etc', dataHome)).rejects.toThrow(
    'no longer in the Trash',
  );
  await expect(restoreCodeEntry(root, 'src/app.ts', 'missing', dataHome)).rejects.toThrow(
    'no longer in the Trash',
  );
  await expect(restoreCodeEntry(root, '../out.ts', 'app.ts', dataHome)).rejects.toThrow(
    'inside this directory',
  );

  await restoreCodeEntry(root, 'src/app.ts', 'app.ts', dataHome);
  expect(await readFile(join(root, 'src/app.ts'), 'utf8')).toBe('app\n');
  expect(await gone(join(dataHome, 'Trash/info/app.ts.trashinfo'))).toBe(true);

  await expect(restoreCodeEntry(root, 'src/app.ts', 'app.ts', dataHome)).rejects.toThrow(
    'no longer in the Trash',
  );
});

it('restores a directory, and never over what’s taken its place', async () => {
  const dataHome = await scratch();
  const root = await repository();

  await trashCodeEntry(root, 'src/lib', dataHome);
  await mkdir(join(root, 'src/lib'));
  await writeFile(join(root, 'src/lib/new.ts'), 'new\n');

  await expect(restoreCodeEntry(root, 'src/lib', 'lib', dataHome)).rejects.toThrow('already there');
  expect(await readFile(join(root, 'src/lib/new.ts'), 'utf8')).toBe('new\n');

  await rm(join(root, 'src/lib'), { recursive: true });
  await restoreCodeEntry(root, 'src/lib', 'lib', dataHome);
  expect(await readFile(join(root, 'src/lib/util.ts'), 'utf8')).toBe('util\n');
});

it.if(process.platform === 'darwin')('says the Mac’s Trash has no way back', async () => {
  const root = await repository();

  await expect(restoreCodeEntry(root, 'src/gone.ts', 'gone.ts')).rejects.toThrow('no way back');
});

it('keeps the file when changing only the case of its name', async () => {
  const root = await repository();

  await moveCodeEntry(root, 'src/app.ts', 'src/APP.ts');
  expect(await readFile(join(root, 'src/APP.ts'), 'utf8')).toBe('app\n');
});

it('refuses changes when Git cannot determine ignored paths', async () => {
  const root = await repository();

  await rm(join(root, '.git'), { recursive: true });
  await writeFile(join(root, '.git'), 'invalid repository');

  await expect(createCodeFile(root, 'new.txt')).rejects.toThrow('Git could not check');
  expect(await gone(join(root, 'new.txt'))).toBe(true);
});

it('creates and moves entries through safe linked parents', async () => {
  const root = await repository();

  await symlink('src/lib', join(root, 'linked'));
  await createCodeFile(root, 'linked/new/deep.txt');
  await moveCodeEntry(root, 'src/app.ts', 'linked/moved.ts');
  expect(await readFile(join(root, 'src/lib/new/deep.txt'), 'utf8')).toBe('');
  expect(await readFile(join(root, 'src/lib/moved.ts'), 'utf8')).toBe('app\n');
});
