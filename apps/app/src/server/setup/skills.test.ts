import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  checkSkills,
  createCliSkills,
  createSkillManager,
  installSkills,
  removeInstalledSkills,
} from './skills';

const roots: string[] = [];
const cleanups: (() => void)[] = [];

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) cleanup();

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const directory = async (skills: [string, string][]) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-setup-skills-'));

  roots.push(root);

  for (const [name, description] of skills) {
    await mkdir(join(root, name, 'references'), { recursive: true });
    await writeFile(
      join(root, name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n`,
    );
    await writeFile(join(root, name, 'references', 'notes.md'), `${description}\n`);
  }

  return root;
};

test('setup installs the missing skills into the owner directory and leaves theirs alone', async () => {
  const bundled = await directory([
    ['pr-description', 'The app copy.'],
    ['gh-stack', 'Manage stacked pull requests.'],
    ['docs-cli', 'Run the docs commands.'],
  ]);

  const owner = await directory([['pr-description', 'My own copy.']]);

  expect((await checkSkills(owner, bundled)).skills).toEqual([
    {
      name: 'docs-cli',
      description: 'Run the docs commands.',
      installed: false,
      status: 'missing',
      origin: 'visor',
    },
    {
      name: 'gh-stack',
      description: 'Manage stacked pull requests.',
      installed: false,
      status: 'missing',
      origin: 'visor',
    },
    {
      name: 'pr-description',
      description: 'The app copy.',
      installed: true,
      status: 'foreign',
      origin: 'visor',
    },
  ]);

  const after = await installSkills(owner, bundled, ['gh-stack', 'pr-description']);

  expect(after.skills.map((skill) => [skill.name, skill.installed, skill.status])).toEqual([
    ['docs-cli', false, 'missing'],
    ['gh-stack', true, 'current'],
    ['pr-description', true, 'foreign'],
  ]);
  expect(await readFile(join(owner, 'gh-stack', 'references', 'notes.md'), 'utf8')).toBe(
    'Manage stacked pull requests.\n',
  );
  expect(await readFile(join(owner, 'pr-description', 'SKILL.md'), 'utf8')).toContain(
    'My own copy.',
  );

  await expect(removeInstalledSkills(owner, bundled, ['pr-description'])).rejects.toThrow(
    "wasn't installed by Visor",
  );

  const removed = await removeInstalledSkills(owner, bundled, ['gh-stack']);

  expect(removed.skills.find((skill) => skill.name === 'gh-stack')).toMatchObject({
    installed: false,
    status: 'missing',
  });
  expect(existsSync(join(owner, 'gh-stack'))).toBe(false);
});

test('a leftover directory that is not a skill is named instead of silently skipped', async () => {
  const bundled = await directory([
    ['gh-stack', 'Manage stacked pull requests.'],
    ['pr-babysit', 'Drive a pull request to green.'],
  ]);

  const owner = await directory([]);

  await mkdir(join(owner, 'gh-stack'));

  await expect(installSkills(owner, bundled, ['gh-stack', 'pr-babysit'])).rejects.toThrow(
    'already has gh-stack',
  );
  expect(
    (await checkSkills(owner, bundled)).skills.find((skill) => skill.name === 'pr-babysit'),
  ).toMatchObject({ installed: true, status: 'current' });
});

test('a checkout carries no skills, so there is nothing to install', async () => {
  const owner = await directory([]);
  // oxlint-disable-next-line no-restricted-syntax -- Kept only to put HOME back after the test points it at its own directory.
  const previous = process.env.HOME;

  cleanups.push(() => {
    process.env.HOME = previous;
  });
  process.env.HOME = '/nowhere';
  expect(await checkSkills(owner, undefined)).toEqual({ folder: owner, skills: [] });
  process.env.HOME = owner;
  expect((await checkSkills(join(owner, 'skills'), undefined)).folder).toBe('~/skills');
  await expect(installSkills(owner, undefined, ['gh-stack'])).rejects.toThrow("doesn't carry");
});

test('installing creates the skills directory when the owner has none yet', async () => {
  const bundled = await directory([['gh-stack', 'Manage stacked pull requests.']]);
  const owner = join(await directory([]), 'missing', 'skills');

  expect((await installSkills(owner, bundled, ['gh-stack'])).skills[0]).toMatchObject({
    installed: true,
    status: 'current',
  });
});

test('delegates to visor skill when the CLI advertises skills, including external CLI skills', async () => {
  const calls: string[][] = [];
  const owner = '/tmp/skills';

  const cli = createCliSkills(
    async () => ({
      status: 'ready',
      cli: { id: 'dessa', version: '0.1.0', name: 'DESSA' },
      capabilities: ['workspaces', 'environment-check', 'skills'],
      others: [],
    }),
    () => '/opt/dessa/visor',
    async (command) => {
      calls.push(command);

      if (command[2] === 'status') {
        return {
          ok: true,
          stderr: '',
          stdout: JSON.stringify({
            directory: owner,
            folder: owner,
            cli: { id: 'dessa', name: 'DESSA' },
            skills: [
              {
                name: 'visor-private-cli',
                description: 'DESSA commands.',
                origin: 'cli',
                status: 'missing',
                installed: false,
                files: ['SKILL.md'],
                path: `${owner}/visor-private-cli`,
              },
            ],
          }),
        };
      }

      return {
        ok: true,
        stderr: '',
        stdout: JSON.stringify({
          directory: owner,
          folder: owner,
          cli: { id: 'dessa', name: 'DESSA' },
          dryRun: false,
          results: [
            {
              name: 'visor-private-cli',
              origin: 'cli',
              before: 'missing',
              action: 'installed',
              path: `${owner}/visor-private-cli`,
            },
          ],
          skills: [
            {
              name: 'visor-private-cli',
              description: 'DESSA commands.',
              origin: 'cli',
              status: 'current',
              installed: true,
              files: ['SKILL.md'],
              path: `${owner}/visor-private-cli`,
            },
          ],
        }),
      };
    },
  );

  const manager = createSkillManager(undefined, cli);

  expect((await manager.check(owner)).skills).toEqual([
    {
      name: 'visor-private-cli',
      description: 'DESSA commands.',
      installed: false,
      status: 'missing',
      origin: 'cli',
      cliName: 'DESSA',
    },
  ]);

  await manager.install(owner, []);
  await manager.install(owner, ['visor-private-cli'], true);
  await manager.remove(owner, ['--force']);

  expect(calls).toEqual([
    ['/opt/dessa/visor', 'skill', 'status', '--dir', owner, '--json'],
    ['/opt/dessa/visor', 'skill', 'status', '--dir', owner, '--json'],
    [
      '/opt/dessa/visor',
      'skill',
      'setup',
      '--dir',
      owner,
      '--force',
      '--json',
      '--',
      'visor-private-cli',
    ],
    ['/opt/dessa/visor', 'skill', 'remove', '--dir', owner, '--json', '--', '--force'],
  ]);
});
