import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { profileRules } from './profile';
import { accessTo, hiddenBy, sandboxRules } from './rules';

const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

// The backend runs that file outside the sandbox, so a chat that could rewrite it could run anything.
test("a sandboxed chat can read the owner's own visor but not rewrite it, through a link too", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-sandbox-cli-')));
  const target = join(root, 'builds', 'visor-9');
  const link = join(root, 'bin', 'visor');

  directories.push(root);
  await mkdir(join(root, 'builds'));
  await mkdir(join(root, 'bin'));
  await writeFile(target, '#!/bin/sh\n', { mode: 0o755 });
  await symlink(target, link);

  const database = join(root, 'profile', 'state.sqlite');
  const rules = profileRules({ database }, { VISOR_CLI_PATH: link });

  expect(accessTo(rules, link)).toBe('read');
  expect(accessTo(rules, target)).toBe('read');
  expect(accessTo(rules, join(root, 'bin', 'other'))).toBe('open');
  expect(accessTo(profileRules({ database }, {}), link)).toBe('open');
  expect(accessTo(profileRules({ database }, { VISOR_CLI_PATH: '' }), link)).toBe('open');
});

// A read-only rule opens its path to read, so one placed after the hidden rules would unhide it.
test("naming a hidden file as the owner's visor doesn't open it to a sandboxed chat", async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-sandbox-cli-')));
  const database = join(root, 'visor', 'state.sqlite');

  directories.push(root);

  expect(hiddenBy(profileRules({ database }, { VISOR_CLI_PATH: database }), database)).toBe(true);
  expect(
    accessTo(profileRules({ database }, { VISOR_CLI_PATH: join(root, 'visor') }), database),
  ).toBe('hidden');
});

// On a Mac /home is an automount, so a Linuxbrew rule there would make every start wait on it.
test("Linuxbrew's programs are read-only on Linux, and a Mac never looks for them", () => {
  const linuxbrew = '/home/linuxbrew/.linuxbrew';

  const rulesOn = (platform: NodeJS.Platform) =>
    sandboxRules({ profile: '/fixture/profile', home: '/fixture/home', platform });

  expect(rulesOn('linux')).toContainEqual({ path: linuxbrew, access: 'read' });
  expect(rulesOn('darwin').map(({ path }) => path)).not.toContain(linuxbrew);
  expect(rulesOn('darwin')).toContainEqual({ path: '/opt/homebrew', access: 'read' });
});

test('a config.json stowed from dotfiles can be read by a sandboxed chat but not rewritten, and the profile stays hidden', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-sandbox-config-')));
  const database = join(root, 'profile', 'state.sqlite');
  const target = join(root, 'dotfiles', 'config.json');

  directories.push(root);
  await mkdir(join(root, 'profile'));
  await mkdir(join(root, 'dotfiles'));
  await writeFile(target, '{}');
  await symlink(target, join(root, 'profile', 'config.json'));

  const rules = profileRules({ database }, {});

  expect(accessTo(rules, target)).toBe('read');
  expect(accessTo(rules, join(root, 'dotfiles', 'other'))).toBe('open');
  expect(accessTo(rules, join(root, 'profile', 'config.json'))).toBe('hidden');
});
