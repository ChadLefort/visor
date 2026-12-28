import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as native from '~/server/files/native';

import { refuseIgnored } from './code-access';
import { duplicateCodeFile, trashCodeEntry } from './file-ops';
import { readCodeFile, readCodeImage, readLargeCodeFile, writeCodeFile } from './files';

const directories: string[] = [];

afterEach(async () => {
  mock.restore();
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), 'pi-code-files-'));

  directories.push(root);
  await mkdir(join(root, 'src'));
  await mkdir(join(root, 'outside'));
  await writeFile(join(root, 'src', 'file.txt'), 'original');
  await writeFile(join(root, 'outside', 'file.txt'), 'secret');

  return root;
};

test('a save refuses a file changed while its replacement was written', async () => {
  const root = await fixture();
  const original = native.nativeOpen;

  spyOn(native, 'nativeOpen').mockImplementation((...args) => {
    if (args[1].startsWith('.pi-')) writeFileSync(join(root, 'src', 'file.txt'), 'external');

    return original(...args);
  });

  const opened = await readCodeFile(root, 'src/file.txt');

  if ('unavailable' in opened) throw new Error(opened.unavailable);

  await expect(
    writeCodeFile(root, { path: 'src/file.txt', text: 'my edit', revision: opened.revision }),
  ).rejects.toThrow('changed on disk');

  expect(await readFile(join(root, 'src', 'file.txt'), 'utf8')).toBe('external');
  expect(await readdir(join(root, 'src'))).toEqual(['file.txt']);
});

// NFS, sshfs, SMB, FUSE and exFAT turn down the atomic rename flags.
test('a copy reads its acquired source after a link replaces the pathname', async () => {
  const root = await fixture();
  const original = native.nativeOpen;

  spyOn(native, 'nativeOpen').mockImplementation((...args) => {
    if (args[1].startsWith('.pi-copy-')) {
      rmSync(join(root, 'src', 'file.txt'));
      symlinkSync(join(root, 'outside', 'file.txt'), join(root, 'src', 'file.txt'));
    }

    return original(...args);
  });

  const copy = await duplicateCodeFile(root, 'src/file.txt');

  expect(await readFile(join(root, copy), 'utf8')).toBe('original');
});

test('Trash moves from the acquired parent when its pathname is replaced', async () => {
  const root = await fixture();
  const dataHome = join(root, 'trash');
  const original = native.nativeMove;
  let swapped = false;

  spyOn(native, 'nativeMove').mockImplementation((...args) => {
    if (args[1] === 'file.txt' && !swapped) {
      swapped = true;
      renameSync(join(root, 'src'), join(root, 'original'));
      symlinkSync(join(root, 'outside'), join(root, 'src'));
    }

    return original(...args);
  });

  await trashCodeEntry(root, 'src/file.txt', dataHome);
  expect(await readFile(join(dataHome, 'Trash', 'files', 'file.txt'), 'utf8')).toBe('original');
  expect(await readFile(join(root, 'outside', 'file.txt'), 'utf8')).toBe('secret');
});

test('text reads follow safe links, including linked parents and large files', async () => {
  const root = await fixture();

  await symlink('src/file.txt', join(root, 'link.txt'));
  await symlink('src', join(root, 'linked'));
  expect(await readCodeFile(root, 'link.txt')).toMatchObject({ text: 'original' });
  expect(await readCodeFile(root, 'linked/file.txt')).toMatchObject({ text: 'original' });

  await writeFile(join(root, 'src/large.txt'), 'x'.repeat(2 * 1024 * 1024 + 1));
  await symlink('src/large.txt', join(root, 'large.txt'));

  const large = await readLargeCodeFile(root, 'large.txt');

  expect(large).toBeInstanceOf(ReadableStream);
  expect((await new Response(large as ReadableStream).json()).text.length).toBe(
    2 * 1024 * 1024 + 1,
  );
});

test('text links cannot reach outside, ignored paths or .git, and images and saves still reject links', async () => {
  const root = await fixture();

  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });
  await writeFile(join(root, '.gitignore'), 'outside/\n');
  await symlink('outside/file.txt', join(root, 'ignored.txt'));
  await symlink('.git/config', join(root, 'config.txt'));
  await symlink('/etc/passwd', join(root, 'escape.txt'));
  await symlink('src/file.txt', join(root, 'safe.png'));
  expect(await readCodeFile(root, 'ignored.txt')).toEqual({
    path: 'ignored.txt',
    size: 0,
    unavailable: expect.stringContaining('Git ignores'),
  });
  expect(await readCodeFile(root, 'config.txt')).toMatchObject({
    unavailable: expect.stringContaining('links outside the directory'),
  });
  expect(await readCodeFile(root, 'escape.txt')).toMatchObject({
    unavailable: expect.stringContaining('links outside the directory'),
  });
  await expect(readCodeFile(root, '../outside.txt')).rejects.toThrow('inside this directory');
  await expect(readCodeImage(root, 'safe.png')).rejects.toThrow('link to another file');
  await expect(writeCodeFile(root, { path: 'safe.png', text: 'no' })).rejects.toThrow(
    'link to another file',
  );
});

test.skipIf(process.platform !== 'darwin')(
  'macOS Trash hands the file to the system tool, whose own timeout stops it',
  async () => {
    const root = await fixture();
    const tool = join(root, 'trash-fixture');
    const result = join(root, 'trashed.json');
    const spawned: { command: string[]; timeout?: number }[] = [];

    await writeFile(
      tool,
      `#!${process.execPath}
import { readFileSync, writeFileSync } from 'node:fs';
writeFileSync(${JSON.stringify(result)}, JSON.stringify({ path: process.argv[2], text: readFileSync(process.argv[2], 'utf8') }));
`,
    );
    await chmod(tool, 0o755);

    const spawn = Bun.spawn;

    spyOn(Bun, 'spawn').mockImplementation(((
      command: string[],
      options: Parameters<typeof Bun.spawn>[1],
    ) => {
      spawned.push({ command, timeout: options?.timeout });

      return spawn(
        command.map((arg) => (arg === '/usr/bin/trash' ? tool : arg)),
        options,
      );
    }) as typeof Bun.spawn);

    await trashCodeEntry(root, 'src/file.txt');

    const { path, text } = JSON.parse(await readFile(result, 'utf8'));

    expect(spawned.find(({ command }) => command[0] === '/usr/bin/trash')?.timeout).toBeGreaterThan(
      0,
    );
    expect(await realpath(path)).toBe(await realpath(join(root, 'src/file.txt')));
    expect(text).toBe('original');
  },
);

test.each([0o755, 0o600])('duplicate preserves source permissions %o', async (mode) => {
  const root = await fixture();

  await chmod(join(root, 'src/file.txt'), mode);

  const copy = await duplicateCodeFile(root, 'src/file.txt');

  expect((await stat(join(root, copy))).mode & 0o777).toBe(mode);
  expect(await readFile(join(root, copy), 'utf8')).toBe('original');
});

test('duplicate retries keep every byte when the earlier copy names already exist', async () => {
  const root = await fixture();
  const bytes = Buffer.alloc(128 * 1024 + 7, 0xa5);

  await writeFile(join(root, 'src/file.txt'), bytes);
  await writeFile(join(root, 'src/file copy.txt'), 'keep first');
  await writeFile(join(root, 'src/file copy 2.txt'), 'keep second');

  const copy = await duplicateCodeFile(root, 'src/file.txt');

  expect(await readFile(join(root, copy))).toEqual(bytes);
  expect(await readFile(join(root, 'src/file copy.txt'), 'utf8')).toBe('keep first');
  expect(await readFile(join(root, 'src/file copy 2.txt'), 'utf8')).toBe('keep second');
});

test('cached reads see edits on disk and newly added gitignore rules immediately', async () => {
  const root = await fixture();

  Bun.spawnSync(['git', 'init', '-q'], { cwd: root });

  const first = await readCodeFile(root, 'src/file.txt');

  expect(first).toMatchObject({ text: 'original' });

  await writeFile(join(root, 'src/file.txt'), 'updated on disk');

  const second = await readCodeFile(root, 'src/file.txt');

  expect(second).toMatchObject({ text: 'updated on disk' });
  expect('revision' in second && 'revision' in first && second.revision !== first.revision).toBe(
    true,
  );

  await writeFile(join(root, '.gitignore'), 'src/file.txt\n');
  expect(await readCodeFile(root, 'src/file.txt')).toMatchObject({
    unavailable: expect.stringContaining('Git ignores'),
  });
});

test('a file in a submodule opens, unless the submodule ignores it', async () => {
  const root = await fixture();
  const sub = join(root, 'sub');

  const git = (cwd: string, ...args: string[]) =>
    Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], {
      cwd,
    });

  await mkdir(sub);
  await writeFile(join(sub, 'a.ts'), 'in the submodule');
  await writeFile(join(sub, 'notes.txt'), 'private');
  git(root, 'init', '-q');
  git(sub, 'init', '-q');
  git(sub, 'add', 'a.ts');
  git(sub, 'commit', '-qm', 'init');
  git(root, 'add', 'sub');

  expect(await readCodeFile(root, 'sub/a.ts')).toMatchObject({ text: 'in the submodule' });
  expect(await readCodeFile(root, 'sub/notes.txt')).toMatchObject({ text: 'private' });

  await writeFile(join(sub, '.git/info/exclude'), 'notes.txt\n');
  expect(await readCodeFile(root, 'sub/notes.txt')).toMatchObject({
    unavailable: expect.stringContaining('Git ignores'),
  });

  const commit = git(sub, 'rev-parse', 'HEAD').stdout.toString().trim();
  const stages = [1, 2, 3].map((stage) => `160000 ${commit} ${stage}\tsub\n`).join('');

  git(root, 'update-index', '--force-remove', 'sub');
  Bun.spawnSync(['git', 'update-index', '--index-info'], { cwd: root, stdin: Buffer.from(stages) });
  expect(git(root, 'ls-files', '--unmerged').stdout.toString()).toBe(stages);
  expect(await refuseIgnored(root, ['sub/a.ts', 'sub/notes.txt'])).toEqual(['sub/notes.txt']);
});
