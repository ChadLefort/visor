import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readEditorConfig } from './editorconfig';

const cleanups: string[] = [];

afterEach(async () => {
  for (const directory of cleanups.splice(0)) await rm(directory, { recursive: true, force: true });
});

const directoryWith = async (files: Record<string, string>) => {
  const outer = await realpath(await mkdtemp(join(tmpdir(), 'pi-editorconfig-')));
  const directory = join(outer, 'project');

  cleanups.push(outer);
  await mkdir(directory);

  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(directory, path, '..'), { recursive: true });
    await writeFile(join(directory, path), text);
  }

  return directory;
};

const resolve = async (path: string, configsByDirectory: Record<string, string>) =>
  readEditorConfig(
    await directoryWith(
      Object.fromEntries(
        Object.entries(configsByDirectory).map(([dir, text]) => [join(dir, '.editorconfig'), text]),
      ),
    ),
    path,
  );

test('keys and known values are any case, comments are passed over and unset clears a value', async () => {
  expect(
    await resolve('a.ts', {
      '': '# Top\nroot = TRUE\n\n; note\n[*.ts]\nINDENT_STYLE = Space\nindent_size = 3\n',
    }),
  ).toEqual({ indentStyle: 'space', indentSize: 3, tabWidth: 3 });
  expect(
    await resolve('a.md', { '': '[*]\nindent_size = 2\n[*.md]\nindent_size = unset\n' }),
  ).toEqual({});
});

test('a comment after a value is part of it, as the spec says, so the value is dropped', async () => {
  expect(await resolve('a.ts', { '': '[*]\nindent_size = 3 # why\nend_of_line = lf\n' })).toEqual({
    endOfLine: 'lf',
  });
});

test.each([
  ['*', 'a.ts', true],
  ['*', 'src/deep/a.ts', true],
  ['*.ts', 'src/a.ts', true],
  ['*.ts', 'src/a.tsx', false],
  ['*.{ts,tsx}', 'src/a.tsx', true],
  ['*.{ts,tsx}', 'src/a.js', false],
  ['{a,b/{c,d}}.ts', 'b/d.ts', true],
  ['{single}.ts', '{single}.ts', true],
  ['{single}.ts', 'single.ts', false],
  ['Makefile', 'cmd/Makefile', true],
  ['src/*.ts', 'src/a.ts', true],
  ['src/*.ts', 'src/deep/a.ts', false],
  ['src/*.ts', 'other/src/a.ts', false],
  ['/a.ts', 'a.ts', true],
  ['/a.ts', 'src/a.ts', false],
  ['src/**.ts', 'src/deep/a.ts', true],
  ['**/test.ts', 'a/b/test.ts', true],
  ['**/test.ts', 'test.ts', true],
  ['src/**/x.ts', 'src/x.ts', true],
  ['src/**/x.ts', 'src/a/b/x.ts', true],
  ['src/**/x.ts', 'srcx.ts', false],
  ['src/**/x.ts', 'other/x.ts', false],
  ['a?.ts', 'ab.ts', true],
  ['a?.ts', 'a/.ts', false],
  ['[abc].ts', 'b.ts', true],
  ['[abc].ts', 'd.ts', false],
  ['[!abc].ts', 'd.ts', true],
  ['[!abc].ts', 'a.ts', false],
  ['[unclosed.ts', '[unclosed.ts', true],
  ['file{1..3}.ts', 'file2.ts', true],
  ['file{1..3}.ts', 'file4.ts', false],
  ['a.b', 'axb', false],
  [String.raw`a\*b`, 'a*b', true],
  [String.raw`a\*b`, 'axb', false],
])('glob %s against %s is %p', async (glob, path, matches) => {
  expect((await resolve(path, { '': `[${glob}]\nindent_style = tab\n` })).indentStyle).toBe(
    matches ? 'tab' : undefined,
  );
});

test('later sections win, and nearer files beat further ones', async () => {
  expect(
    await resolve('src/a.ts', {
      src: '[*]\nindent_size = 4\n[*.ts]\nindent_size = 8\n',
      '': '[*]\nindent_size = 2\nindent_style = tab\nend_of_line = crlf\n',
    }),
  ).toEqual({ indentStyle: 'tab', indentSize: 8, tabWidth: 8, endOfLine: 'crlf' });
});

test('a section is relative to the directory its file is in', async () => {
  const files = { src: '[lib/*.ts]\nindent_size = 3\n' };

  expect((await resolve('src/lib/a.ts', files)).indentSize).toBe(3);
  expect((await resolve('lib/a.ts', files)).indentSize).toBeUndefined();
});

test('a tab-sized indent is whatever a tab is, and values Visor can’t use are dropped', async () => {
  expect(await resolve('a.ts', { '': '[*]\nindent_size = tab\ntab_width = 6\n' })).toEqual({
    indentSize: 6,
    tabWidth: 6,
  });
  expect(await resolve('a.ts', { '': '[*]\nindent_style = tab\n' })).toEqual({
    indentStyle: 'tab',
  });
  expect(
    await resolve('a.ts', {
      '': '[*]\nindent_style = sideways\nindent_size = 99\ntab_width = none\nend_of_line = cr\n',
    }),
  ).toEqual({});
});

test('files are read from the file’s directory up, stopping at root = true', async () => {
  const directory = await directoryWith({
    '.editorconfig': '[*]\nindent_size = 2\nend_of_line = lf\n',
    'a/.editorconfig': 'root = true\n[*]\nindent_style = tab\n',
    'a/b/.editorconfig': '[*.ts]\ntab_width = 5\n',
    'a/b/c.ts': '',
  });

  expect(await readEditorConfig(directory, 'a/b/c.ts')).toEqual({
    indentStyle: 'tab',
    indentSize: 5,
    tabWidth: 5,
  });
  expect(await readEditorConfig(directory, 'other.ts')).toEqual({
    indentSize: 2,
    tabWidth: 2,
    endOfLine: 'lf',
  });
});

test('nothing above the directory counts, even without root = true', async () => {
  const directory = await directoryWith({ 'a.ts': '' });

  await writeFile(join(directory, '..', '.editorconfig'), '[*]\nindent_size = 7\n');

  expect(await readEditorConfig(directory, 'a.ts')).toEqual({});
});

test('a link only counts as far as it stays a real .editorconfig in the directory', async () => {
  const directory = await directoryWith({
    'secret.env': '[*]\nindent_size = 3\n',
    'nested/.editorconfig': '[*]\nindent_size = 4\n',
    'one/a.ts': '',
    'two/a.ts': '',
    'three/a.ts': '',
    'four/a.ts': '',
  });

  const outside = join(directory, '..');

  await writeFile(join(outside, '.editorconfig'), '[*]\nindent_size = 5\n');
  await symlink(join(directory, 'secret.env'), join(directory, 'one/.editorconfig'));
  await symlink(join(outside, '.editorconfig'), join(directory, 'two/.editorconfig'));
  await symlink(join(directory, 'nested/.editorconfig'), join(directory, 'three/.editorconfig'));
  await symlink(outside, join(directory, 'out'));
  await mkdir(join(directory, 'four/.editorconfig'));

  expect(await readEditorConfig(directory, 'one/a.ts')).toEqual({});
  expect(await readEditorConfig(directory, 'two/a.ts')).toEqual({});
  expect(await readEditorConfig(directory, 'three/a.ts')).toEqual({ indentSize: 4, tabWidth: 4 });
  expect(await readEditorConfig(directory, 'out/a.ts')).toEqual({});
  expect(await readEditorConfig(directory, 'four/a.ts')).toEqual({});
});

test('one too big to be a config file is passed over', async () => {
  const directory = await directoryWith({
    '.editorconfig': `[*]\nindent_size = 4\n#${'x'.repeat(70 * 1024)}\n`,
    'a.ts': '',
  });

  expect(await readEditorConfig(directory, 'a.ts')).toEqual({});
});

test.each(['../a.ts', '/etc/hosts', 'a/../../b.ts', 'a\0b'])('%j is refused', async (path) => {
  const directory = await directoryWith({ 'a.ts': '' });

  await expect(readEditorConfig(directory, path)).rejects.toThrow('inside this directory');
});

test('cached editorconfig updates when .editorconfig changes on disk', async () => {
  const directory = await directoryWith({
    '.editorconfig': '[*.ts]\nindent_size = 2\n',
    'a.ts': '',
  });

  expect(await readEditorConfig(directory, 'a.ts')).toEqual({ indentSize: 2, tabWidth: 2 });

  await writeFile(join(directory, '.editorconfig'), '[*.ts]\nindent_size = 4\n');
  expect(await readEditorConfig(directory, 'a.ts')).toEqual({ indentSize: 4, tabWidth: 4 });
});
