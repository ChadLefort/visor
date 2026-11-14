import { expect, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
// oxlint-disable-next-line no-restricted-syntax -- Compared with the search path, never written to.
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { absoluteFolders, installFolders, searchPath } from './search-path';

test('only absolute PATH folders are searched', () => {
  expect(absoluteFolders('bin:/usr/bin::./node_modules/.bin:~/bin:/opt/tool')).toEqual([
    '/usr/bin',
    '/opt/tool',
  ]);
  expect(absoluteFolders('')).toEqual([]);
});

test('the search path is PATH first, then the install folders, once each', () => {
  expect(installFolders('/home/owner', 'linux')).toEqual([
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
    ...installFolders(homedir()).filter((folder) => folder.startsWith('/home/linuxbrew')),
  ]);
});

// On a Mac /home is an automount, so each look in Linuxbrew's folder there waits on it.
test('a Mac never looks in the Linuxbrew folder', () => {
  expect(installFolders('/Users/owner', 'darwin')).toEqual([
    '/Users/owner/.local/bin',
    '/opt/homebrew/bin',
    '/usr/local/bin',
  ]);
});

test('finds a command in a folder added to PATH after Visor started, which Bun.which alone misses', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'pi-search-path-'));
  const command = join(folder, 'pi-late-command');
  const before = process.env.PATH;

  await writeFile(command, '#!/bin/sh\n', { mode: 0o755 });
  process.env.PATH = `${folder}${delimiter}${before ?? ''}`;

  try {
    expect(Bun.which('pi-late-command', { PATH: searchPath() })).toBe(command);
  } finally {
    process.env.PATH = before;
    await rm(folder, { recursive: true, force: true });
  }
});
