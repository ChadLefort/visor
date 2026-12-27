import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { bundleSkills, REPOSITORY_SKILLS, skillSources } from './release-skills';
import release from './release.json';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const directory = async (skills: [string, string][]) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-release-skills-'));

  roots.push(root);

  for (const [name, body] of skills) {
    await mkdir(join(root, name, 'references'), { recursive: true });
    await writeFile(join(root, name, 'SKILL.md'), `---\nname: ${name}\n---\n\n${body}\n`);
    await writeFile(join(root, name, 'references', 'notes.md'), `${body}\n`);
  }

  return root;
};

test('the release takes each skill whole from the repository', async () => {
  const repository = await directory([
    ['merge-conflict', 'Stacks.'],
    ['pr-description', 'Descriptions.'],
  ]);

  const sources = skillSources(['merge-conflict', 'pr-description'], repository);

  expect(sources).toEqual([
    { name: 'merge-conflict', source: join(repository, 'merge-conflict') },
    { name: 'pr-description', source: join(repository, 'pr-description') },
  ]);

  const app = join(await directory([]), 'skills');

  await bundleSkills(sources, app);

  expect((await readdir(app)).sort()).toEqual(['merge-conflict', 'pr-description']);
  expect(await readFile(join(app, 'pr-description', 'references', 'notes.md'), 'utf8')).toBe(
    'Descriptions.\n',
  );
});

test('a listed skill the repository lacks fails the release before it builds', async () => {
  const repository = await directory([['merge-conflict', 'Stacks.']]);

  await mkdir(join(repository, 'pr-babysit'));

  expect(() => skillSources(['merge-conflict', 'pr-babysit'], repository)).toThrow(
    `desktop/release.json lists pr-babysit, which isn't a skill in ${repository}.`,
  );
  expect(() => skillSources(['../merge-conflict'], repository)).toThrow('lists ../merge-conflict');
});

test('every skill the release lists is in the repository', () => {
  expect(skillSources(release.skills, REPOSITORY_SKILLS).map(({ name }) => name)).toEqual(
    release.skills,
  );
});

// The bracket keeps this file from matching the term itself.
test('no skill in the repository names a team or its product', async () => {
  const files = await Array.fromAsync(new Bun.Glob('**/*').scan({ cwd: REPOSITORY_SKILLS }));

  expect(files).toContain('pr-description/SKILL.md');

  for (const file of files) {
    expect({ file, text: await Bun.file(join(REPOSITORY_SKILLS, file)).text() }).not.toMatchObject({
      text: expect.stringMatching(/d[e]ssa/i),
    });
  }
});
