import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { checkSkills, installSkills } from './skills';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const folder = async (skills: [string, string][]) => {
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

test('setup installs the missing skills into the owner folder and leaves theirs alone', async () => {
  const bundled = await folder([
    ['pr-description', 'The app copy.'],
    ['gh-stack', 'Manage stacked pull requests.'],
    ['docs-cli', 'Run the docs commands.'],
  ]);

  const owner = await folder([['pr-description', 'My own copy.']]);

  expect(checkSkills(owner, bundled).skills).toEqual([
    { name: 'docs-cli', description: 'Run the docs commands.', installed: false },
    { name: 'gh-stack', description: 'Manage stacked pull requests.', installed: false },
    { name: 'pr-description', description: 'The app copy.', installed: true },
  ]);

  const after = await installSkills(owner, bundled, ['gh-stack', 'pr-description']);

  expect(after.skills.map((skill) => [skill.name, skill.installed])).toEqual([
    ['docs-cli', false],
    ['gh-stack', true],
    ['pr-description', true],
  ]);
  expect(await readFile(join(owner, 'gh-stack', 'references', 'notes.md'), 'utf8')).toBe(
    'Manage stacked pull requests.\n',
  );
  expect(await readFile(join(owner, 'pr-description', 'SKILL.md'), 'utf8')).toContain(
    'My own copy.',
  );
});

test('a leftover folder that is not a skill is named instead of silently skipped', async () => {
  const bundled = await folder([
    ['gh-stack', 'Manage stacked pull requests.'],
    ['pr-babysit', 'Drive a pull request to green.'],
  ]);

  const owner = await folder([]);

  await mkdir(join(owner, 'gh-stack'));

  await expect(installSkills(owner, bundled, ['gh-stack', 'pr-babysit'])).rejects.toThrow(
    'already has gh-stack',
  );
  // The other skill still went in.
  expect(
    checkSkills(owner, bundled).skills.find((skill) => skill.name === 'pr-babysit'),
  ).toMatchObject({ installed: true });
});

test('a checkout carries no skills, so there is nothing to install', async () => {
  const owner = await folder([]);

  expect(checkSkills(owner, undefined, '/nowhere')).toEqual({ folder: owner, skills: [] });
  expect(checkSkills(join(owner, 'skills'), undefined, owner).folder).toBe('~/skills');
  await expect(installSkills(owner, undefined, ['gh-stack'])).rejects.toThrow("doesn't carry");
});

test('installing creates the skills folder when the owner has none yet', async () => {
  const bundled = await folder([['gh-stack', 'Manage stacked pull requests.']]);
  const owner = join(await folder([]), 'missing', 'skills');

  expect((await installSkills(owner, bundled, ['gh-stack'])).skills[0]?.installed).toBe(true);
});
