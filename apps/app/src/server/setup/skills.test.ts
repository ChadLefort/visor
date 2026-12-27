import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createCliSkills, createSkillManager } from './skills';
import { bundledSkillManager } from './skills.fixture';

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
    ['merge-conflict', 'Resolve rebase conflicts.'],
    ['docs-cli', 'Run the docs commands.'],
  ]);

  const owner = await directory([['pr-description', 'My own copy.']]);
  const skills = bundledSkillManager(bundled);

  expect((await skills.check(owner)).skills).toEqual([
    {
      name: 'docs-cli',
      description: 'Run the docs commands.',
      installed: false,
      status: 'missing',
      origin: 'visor',
    },
    {
      name: 'merge-conflict',
      description: 'Resolve rebase conflicts.',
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

  const after = await skills.install(owner, ['merge-conflict', 'pr-description']);

  expect(after.skills.map((skill) => [skill.name, skill.installed, skill.status])).toEqual([
    ['docs-cli', false, 'missing'],
    ['merge-conflict', true, 'current'],
    ['pr-description', true, 'foreign'],
  ]);
  expect(await readFile(join(owner, 'merge-conflict', 'references', 'notes.md'), 'utf8')).toBe(
    'Resolve rebase conflicts.\n',
  );
  expect(await readFile(join(owner, 'pr-description', 'SKILL.md'), 'utf8')).toContain(
    'My own copy.',
  );

  await expect(skills.remove(owner, ['pr-description'])).rejects.toThrow(
    "wasn't installed by Visor",
  );

  const removed = await skills.remove(owner, ['merge-conflict']);

  expect(removed.skills.find((skill) => skill.name === 'merge-conflict')).toMatchObject({
    installed: false,
    status: 'missing',
  });
  expect(existsSync(join(owner, 'merge-conflict'))).toBe(false);
});

test('a leftover directory that is not a skill is named instead of silently skipped', async () => {
  const bundled = await directory([
    ['merge-conflict', 'Resolve rebase conflicts.'],
    ['pr-babysit', 'Drive a pull request to green.'],
  ]);

  const owner = await directory([]);
  const skills = bundledSkillManager(bundled);

  await mkdir(join(owner, 'merge-conflict'));

  await expect(skills.install(owner, ['merge-conflict', 'pr-babysit'])).rejects.toThrow(
    'already has merge-conflict',
  );
  expect(
    (await skills.check(owner)).skills.find((skill) => skill.name === 'pr-babysit'),
  ).toMatchObject({ installed: true, status: 'current' });
});

test('a checkout carries no skills, so there is nothing to install', async () => {
  const owner = await directory([]);
  const skills = bundledSkillManager(undefined);
  // oxlint-disable-next-line no-restricted-syntax -- Kept only to put HOME back after the test points it at its own directory.
  const previous = process.env.HOME;

  cleanups.push(() => {
    process.env.HOME = previous;
  });
  process.env.HOME = '/nowhere';
  expect(await skills.check(owner)).toEqual({ folder: owner, skills: [] });
  process.env.HOME = owner;
  expect((await skills.check(join(owner, 'skills'))).folder).toBe('~/skills');
  await expect(skills.install(owner, ['merge-conflict'])).rejects.toThrow("doesn't carry");
});

test('installing creates the skills directory when the owner has none yet', async () => {
  const bundled = await directory([['merge-conflict', 'Resolve rebase conflicts.']]);
  const owner = join(await directory([]), 'missing', 'skills');

  const skills = bundledSkillManager(bundled);

  expect((await skills.install(owner, ['merge-conflict'])).skills[0]).toMatchObject({
    installed: true,
    status: 'current',
  });
});

const standInCli = async (owner: string) => {
  const folder = await mkdtemp(join(tmpdir(), 'visor-setup-cli-'));
  const cli = { id: 'acme', name: 'Acme' };

  const skill = {
    name: 'visor-private-cli',
    description: 'Acme commands.',
    origin: 'cli',
    files: ['SKILL.md'],
    path: `${owner}/visor-private-cli`,
  };

  const previous = process.env.VISOR_CLI_PATH;

  roots.push(folder);
  cleanups.push(() => {
    if (previous === undefined) delete process.env.VISOR_CLI_PATH;
    else process.env.VISOR_CLI_PATH = previous;
  });

  await writeFile(
    join(folder, 'status.json'),
    JSON.stringify({
      directory: owner,
      folder: owner,
      cli,
      skills: [{ ...skill, status: 'missing', installed: false }],
    }),
  );
  await writeFile(
    join(folder, 'action.json'),
    JSON.stringify({
      directory: owner,
      folder: owner,
      cli,
      dryRun: false,
      results: [
        {
          name: skill.name,
          origin: 'cli',
          before: 'missing',
          action: 'installed',
          path: skill.path,
        },
      ],
      skills: [{ ...skill, status: 'current', installed: true }],
    }),
  );
  await writeFile(
    join(folder, 'visor'),
    [
      '#!/bin/sh',
      'here=$(dirname "$0")',
      String.raw`printf '%s\n' "$*" >> "$here/calls"`,
      'if [ "$2" = status ]; then cat "$here/status.json"; else cat "$here/action.json"; fi',
      '',
    ].join('\n'),
    { mode: 0o755 },
  );

  process.env.VISOR_CLI_PATH = join(folder, 'visor');

  return { calls: async () => (await readFile(join(folder, 'calls'), 'utf8')).trim().split('\n') };
};

test('delegates to visor skill when the CLI advertises skills, including external CLI skills', async () => {
  const owner = '/tmp/skills';
  const { calls } = await standInCli(owner);

  const cli = createCliSkills(async () => ({
    status: 'ready',
    cli: { id: 'acme', version: '0.1.0', name: 'Acme' },
    capabilities: ['workspaces', 'environment-check', 'skills'],
    others: [],
  }));

  const manager = createSkillManager(undefined, cli);

  expect((await manager.check(owner)).skills).toEqual([
    {
      name: 'visor-private-cli',
      description: 'Acme commands.',
      installed: false,
      status: 'missing',
      origin: 'cli',
      cliName: 'Acme',
    },
  ]);

  await manager.install(owner, []);
  await manager.install(owner, ['visor-private-cli'], true);
  await manager.remove(owner, ['--force']);

  expect(await calls()).toEqual([
    `skill status --dir ${owner} --json`,
    `skill status --dir ${owner} --json`,
    `skill setup --dir ${owner} --force --json -- visor-private-cli`,
    `skill remove --dir ${owner} --json -- --force`,
  ]);
});
