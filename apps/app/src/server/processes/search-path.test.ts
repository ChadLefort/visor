import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
// oxlint-disable-next-line no-restricted-syntax -- Compared with the search path, never written to.
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { absoluteDirectories, findCommand, installDirectories, searchPath } from './search-path';

test('only absolute PATH directories are searched', () => {
  expect(absoluteDirectories('bin:/usr/bin::./node_modules/.bin:~/bin:/opt/tool')).toEqual([
    '/usr/bin',
    '/opt/tool',
  ]);
  expect(absoluteDirectories('')).toEqual([]);
});

test('in WSL, the folders of a Windows drive are not searched, and elsewhere /mnt is like any other', () => {
  const path = '/usr/bin:/mnt/c/Program Files/nodejs:/mnt/c:/mnt/data/bin';

  expect(absoluteDirectories(path, '5.15.167.4-microsoft-standard-WSL2')).toEqual([
    '/usr/bin',
    '/mnt/data/bin',
  ]);
  expect(absoluteDirectories(path, '6.8.0-60-generic')).toEqual(path.split(':'));
});

test('the search path is PATH first, then the install directories, once each', () => {
  expect(installDirectories('/home/owner', 'linux')).toEqual([
    '/home/owner/.local/bin',
    '/opt/homebrew/bin',
    '/home/linuxbrew/.linuxbrew/bin',
    '/usr/local/bin',
  ]);
  expect(searchPath('/usr/bin:relative:/usr/local/bin').split(':')).toEqual([
    '/usr/bin',
    '/usr/local/bin',
    join(homedir(), '.local/bin'),
    '/opt/homebrew/bin',
    ...installDirectories(homedir()).filter((directory) => directory.startsWith('/home/linuxbrew')),
  ]);
});

test('a Mac never looks in the Linuxbrew directory', () => {
  expect(installDirectories('/Users/owner', 'darwin')).toEqual([
    '/Users/owner/.local/bin',
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]);
});

test('a command is looked for in the install directories, then absolute PATH entries, then the fallbacks', async () => {
  const checked: string[] = [];

  const lookup = {
    home: '/fixture-home',
    path: 'bin:/fixture-bin',
    executable: async (path: string) => {
      checked.push(path);

      return path === '/fixture-fallback/tool';
    },
  };

  expect(await findCommand('tool', lookup, ['/fixture-fallback/tool'])).toBe(
    '/fixture-fallback/tool',
  );
  expect(checked).toEqual([
    ...installDirectories('/fixture-home').map((directory) => join(directory, 'tool')),
    '/fixture-bin/tool',
    '/fixture-fallback/tool',
  ]);
  expect(await findCommand('tool', lookup)).toBeUndefined();
});

test('finds a command in a directory added to PATH after Visor started, which Bun.which alone misses', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pi-search-path-'));
  const command = join(directory, 'pi-late-command');
  const before = process.env.PATH;

  await writeFile(command, '#!/bin/sh\n', { mode: 0o755 });
  process.env.PATH = `${directory}${delimiter}${before ?? ''}`;

  try {
    expect(Bun.which('pi-late-command', { PATH: searchPath() })).toBe(command);
  } finally {
    process.env.PATH = before;
    await rm(directory, { recursive: true, force: true });
  }
});
