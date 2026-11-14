import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { readEditorConfig, resolveEditorConfig } from './editorconfig';

const cleanups: string[] = [];

afterEach(async () => {
  for (const folder of cleanups.splice(0)) await rm(folder, { recursive: true, force: true });
});

const folderWith = async (files: Record<string, string>) => {
  const outer = await realpath(await mkdtemp(join(tmpdir(), 'pi-editorconfig-')));
  const folder = join(outer, 'project');

  cleanups.push(outer);
  await mkdir(folder);

  for (const [path, text] of Object.entries(files)) {
    await mkdir(join(folder, path, '..'), { recursive: true });
    await writeFile(join(folder, path), text);
  }

  return folder;
};

const ROOT = '/project';

// The nearest folder first, as readEditorConfig hands them over.
const resolve = (path: string, files: Record<string, string>) =>
  resolveEditorConfig(
    ROOT,
    path,
    Object.entries(files).map(([dir, text]) => ({
      name: join(ROOT, dir, '.editorconfig'),
      contents: Buffer.from(text),
    })),
  );

test('keys and known values are any case, comments are passed over and unset clears a value', () => {
  expect(
    resolve('a.ts', {
      '': '# Top\nroot = TRUE\n\n; note\n[*.ts]\nINDENT_STYLE = Space\nindent_size = 3\n',
    }),
  ).toEqual({ indentStyle: 'space', indentSize: 3, tabWidth: 3 });
  expect(resolve('a.md', { '': '[*]\nindent_size = 2\n[*.md]\nindent_size = unset\n' })).toEqual(
    {},
  );
});

test('a comment after a value is part of it, as the spec says, so the value is dropped', () => {
  expect(resolve('a.ts', { '': '[*]\nindent_size = 3 # why\nend_of_line = lf\n' })).toEqual({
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
  ['a\\*b', 'a*b', true],
  ['a\\*b', 'axb', false],
])('glob %s against %s is %p', (glob, path, matches) => {
  expect(resolve(path, { '': `[${glob}]\nindent_style = tab\n` }).indentStyle).toBe(
    matches ? 'tab' : undefined,
  );
});

test('later sections win, and nearer files beat further ones', () => {
  expect(
    resolve('src/a.ts', {
      src: '[*]\nindent_size = 4\n[*.ts]\nindent_size = 8\n',
      '': '[*]\nindent_size = 2\nindent_style = tab\nend_of_line = crlf\n',
    }),
  ).toEqual({ indentStyle: 'tab', indentSize: 8, tabWidth: 8, endOfLine: 'crlf' });
});

test('a section is relative to the folder its file is in', () => {
  const files = { src: '[lib/*.ts]\nindent_size = 3\n' };

  expect(resolve('src/lib/a.ts', files).indentSize).toBe(3);
  expect(resolve('lib/a.ts', files).indentSize).toBeUndefined();
});

test('a tab-sized indent is whatever a tab is, and values Visor can’t use are dropped', () => {
  expect(resolve('a.ts', { '': '[*]\nindent_size = tab\ntab_width = 6\n' })).toEqual({
    indentSize: 6,
    tabWidth: 6,
  });
  expect(resolve('a.ts', { '': '[*]\nindent_style = tab\n' })).toEqual({ indentStyle: 'tab' });
  expect(
    resolve('a.ts', {
      '': '[*]\nindent_style = sideways\nindent_size = 99\ntab_width = none\nend_of_line = cr\n',
    }),
  ).toEqual({});
});

test('files are read from the file’s folder up, stopping at root = true', async () => {
  const folder = await folderWith({
    '.editorconfig': '[*]\nindent_size = 2\nend_of_line = lf\n',
    'a/.editorconfig': 'root = true\n[*]\nindent_style = tab\n',
    'a/b/.editorconfig': '[*.ts]\ntab_width = 5\n',
    'a/b/c.ts': '',
  });

  expect(await readEditorConfig(folder, 'a/b/c.ts')).toEqual({
    indentStyle: 'tab',
    indentSize: 5,
    tabWidth: 5,
  });
  expect(await readEditorConfig(folder, 'other.ts')).toEqual({
    indentSize: 2,
    tabWidth: 2,
    endOfLine: 'lf',
  });
});

test('nothing above the folder counts, even without root = true', async () => {
  const folder = await folderWith({ 'a.ts': '' });

  await writeFile(join(folder, '..', '.editorconfig'), '[*]\nindent_size = 7\n');

  expect(await readEditorConfig(folder, 'a.ts')).toEqual({});
});

test('a link only counts as far as it stays a real .editorconfig in the folder', async () => {
  const folder = await folderWith({
    'secret.env': '[*]\nindent_size = 3\n',
    'nested/.editorconfig': '[*]\nindent_size = 4\n',
    'one/a.ts': '',
    'two/a.ts': '',
    'three/a.ts': '',
    'four/a.ts': '',
  });

  const outside = join(folder, '..');

  await writeFile(join(outside, '.editorconfig'), '[*]\nindent_size = 5\n');
  await symlink(join(folder, 'secret.env'), join(folder, 'one/.editorconfig'));
  await symlink(join(outside, '.editorconfig'), join(folder, 'two/.editorconfig'));
  await symlink(join(folder, 'nested/.editorconfig'), join(folder, 'three/.editorconfig'));
  await symlink(outside, join(folder, 'out'));
  await mkdir(join(folder, 'four/.editorconfig'));

  expect(await readEditorConfig(folder, 'one/a.ts')).toEqual({});
  expect(await readEditorConfig(folder, 'two/a.ts')).toEqual({});
  expect(await readEditorConfig(folder, 'three/a.ts')).toEqual({ indentSize: 4, tabWidth: 4 });
  expect(await readEditorConfig(folder, 'out/a.ts')).toEqual({});
  expect(await readEditorConfig(folder, 'four/a.ts')).toEqual({});
});

test('one too big to be a config file is passed over', async () => {
  const folder = await folderWith({
    '.editorconfig': `[*]\nindent_size = 4\n#${'x'.repeat(70 * 1024)}\n`,
    'a.ts': '',
  });

  expect(await readEditorConfig(folder, 'a.ts')).toEqual({});
});

test.each(['../a.ts', '/etc/hosts', 'a/../../b.ts', 'a\0b'])('%j is refused', async (path) => {
  const folder = await folderWith({ 'a.ts': '' });

  await expect(readEditorConfig(folder, path)).rejects.toThrow('inside this folder');
});
