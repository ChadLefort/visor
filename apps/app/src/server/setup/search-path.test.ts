import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
// oxlint-disable-next-line no-restricted-syntax -- Compared with the search path, never written to.
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { absoluteDirectories, installDirectories, searchPath } from './search-path';

test('only absolute PATH directories are searched', () => {
  expect(absoluteDirectories('bin:/usr/bin::./node_modules/.bin:~/bin:/opt/tool')).toEqual([
    '/usr/bin',
    '/opt/tool',
  ]);
  expect(absoluteDirectories('')).toEqual([]);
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

// oxlint-disable-next-line visor/comments
// On a Mac /home is an automount, so each look in Linuxbrew's directory there waits on it.
test('a Mac never looks in the Linuxbrew directory', () => {
  expect(installDirectories('/Users/owner', 'darwin')).toEqual([
    '/Users/owner/.local/bin',
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]);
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
