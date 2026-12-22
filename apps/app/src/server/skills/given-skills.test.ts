import { afterEach, beforeEach, expect, it } from 'bun:test';
import { chmod, mkdir, mkdtemp, realpath, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { skillsToGive } from './given-skills';

let home: string;
let root: string;

beforeEach(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'visor-given-skills-')));
  root = join(home, 'skills');
  await mkdir(root);
});

afterEach(() => rm(home, { recursive: true, force: true }));

const skill = (name: string) => `---\nname: ${name}\ndescription: Use ${name}.\n---\n\nDo it.\n`;

const lay = async (directory: string, files: Record<string, string>) => {
  for (const [path, text] of Object.entries(files)) await Bun.write(join(directory, path), text);
};

const git = async (directory: string, ...args: string[]) => {
  await mkdir(directory, { recursive: true });
  expect(await Bun.spawn(['git', ...args], { cwd: directory, stdout: 'ignore' }).exited).toBe(0);
};

const given = async () => (await skillsToGive(root)).files.map(({ path }) => path);

it('gives a skill with its files and whether they run, and none of the owner’s .env files', async () => {
  await lay(root, {
    'tidy/SKILL.md': skill('tidy'),
    'tidy/scripts/run.sh': '#!/bin/sh',
    'tidy/.env': 'KEY=1',
    'tidy/.env.local': 'KEY=1',
    'tidy/scripts/prod.env': 'KEY=1',
    'tidy/scripts/prod.env.local': 'KEY=1',
    'note.md': skill('note'),
    'README.md': 'Not a skill.',
    'notes/private.txt': 'Not in a skill.',
  });

  await chmod(join(root, 'tidy/scripts/run.sh'), 0o755);

  const { files } = await skillsToGive(root);

  expect(files.map(({ path, mode }) => [path, mode])).toEqual([
    ['note.md', 0o644],
    ['tidy/SKILL.md', 0o644],
    ['tidy/scripts/run.sh', 0o755],
  ]);
});

it('leaves out what Git ignores, also in a skill that’s a link into another repository', async () => {
  const shared = join(home, 'dotfiles');

  await git(shared, 'init', '--quiet');
  await lay(shared, {
    '.gitignore': 'token.txt\nout/\n',
    'skills/deploy/SKILL.md': skill('deploy'),
    'skills/deploy/token.txt': 'secret',
    'skills/deploy/out/log.txt': 'secret',
    'skills/deploy/new.md': 'Not committed yet.',
  });
  await symlink('token.txt', join(shared, 'skills/deploy/copy.txt'));
  await symlink('out', join(shared, 'skills/deploy/logs'));
  await symlink(join(shared, 'skills/deploy'), join(root, 'deploy'));

  expect(await given()).toEqual(['deploy/SKILL.md', 'deploy/new.md']);
});

it('follows links inside the skills, never one that leads out of them or round in circles', async () => {
  await lay(home, { 'private/key.txt': 'secret', 'elsewhere.md': skill('linked') });

  await lay(root, {
    'tidy/SKILL.md': skill('tidy'),
    'shared/rules.md': 'Be brief.',
  });

  await symlink('../shared', join(root, 'tidy/shared'));
  await symlink('.', join(root, 'tidy/again'));
  await symlink(join(home, 'private'), join(root, 'tidy/private'));
  await symlink(join(home, 'private/key.txt'), join(root, 'tidy/key.txt'));
  await mkdir(join(root, 'linked'));
  await symlink(join(home, 'elsewhere.md'), join(root, 'linked/SKILL.md'));

  const paths = await given();

  expect(paths).toContain('tidy/shared/rules.md');
  expect(paths).toContain('linked/SKILL.md');
  expect(paths.filter((path) => /private|key|again/.test(path))).toEqual([]);
});

it('leaves out a skill that’s too big and gives the rest', async () => {
  await lay(root, {
    'big/SKILL.md': skill('big'),
    'big/model.bin': 'x'.repeat(33 * 1024 * 1024),
    'tidy/SKILL.md': skill('tidy'),
  });

  expect(await given()).toEqual(['tidy/SKILL.md']);
});

it('has the same version until a skill changes', async () => {
  await lay(root, { 'tidy/SKILL.md': skill('tidy'), 'tidy/run.sh': 'true' });

  const { version } = await skillsToGive(root);

  expect((await skillsToGive(root)).version).toBe(version);
  await chmod(join(root, 'tidy/run.sh'), 0o755);
  expect((await skillsToGive(root)).version).not.toBe(version);
});
