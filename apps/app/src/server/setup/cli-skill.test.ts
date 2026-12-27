import { afterEach, expect, test } from 'bun:test';
import { mkdir, mkdtemp, readFile, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { requireTestHome } from '@visor/testing/isolation/isolation';

import { createSetup } from './setup';
import { createCliSkills } from './skills';

const testHome = requireTestHome();
const testShell = process.env.SHELL;
const BUNDLED = join(import.meta.dir, '../../../desktop/skills');
const roots: string[] = [];

afterEach(async () => {
  process.env.HOME = testHome;

  if (testShell === undefined) delete process.env.SHELL;
  else process.env.SHELL = testShell;

  delete process.env.VISOR_BUNDLED_TOOLS;
  delete process.env.VISOR_BUNDLED_SKILLS;
  delete process.env.VISOR_APP_MANIFEST;

  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const open = async () => {
  const home = await mkdtemp(join(tmpdir(), 'visor-cli-skill-'));
  const tools = join(home, 'app/bin');
  const skillsRoot = join(home, '.agents/skills');

  roots.push(home);
  await mkdir(tools, { recursive: true });
  await writeFile(join(tools, 'visor'), '');
  process.env.HOME = home;
  process.env.SHELL = '/bin/sh';
  process.env.VISOR_BUNDLED_TOOLS = tools;
  process.env.VISOR_BUNDLED_SKILLS = BUNDLED;
  process.env.VISOR_APP_MANIFEST = join(home, 'app/app.json');

  const setup = createSetup(async () => ({ skillsRoot }) as never, {
    signedIn: () => {},
    signedOut: async () => {},
    reloadModels: async () => {},
    listClaudeModels: async () => {},
    cliSkills: createCliSkills(async () => ({ status: 'missing' })),
  });

  return { home, tools, setup, skillsRoot, skill: join(skillsRoot, 'visor-cli/SKILL.md') };
};

test('linking visor adds its skill to the skills folder', async () => {
  const { home, tools, setup, skill } = await open();
  const linked = await setup.linkTool('visor');

  expect(linked.skill).toBe('The visor-cli skill is in ~/.agents/skills.');
  expect(await readlink(join(home, '.local/bin/visor'))).toBe(join(tools, 'visor'));
  expect(await readFile(skill, 'utf8')).toBe(
    await readFile(join(BUNDLED, 'visor-cli/SKILL.md'), 'utf8'),
  );
});

test('linking visor leaves a skill of that name the owner made or changed', async () => {
  const made = await open();

  await mkdir(join(made.skillsRoot, 'visor-cli'), { recursive: true });
  await writeFile(made.skill, 'my own');
  expect((await made.setup.linkTool('visor')).skill).toContain('left it as it is');
  expect(await readFile(made.skill, 'utf8')).toBe('my own');

  const changed = await open();

  await changed.setup.installSkills(['visor-cli']);
  await writeFile(changed.skill, 'changed');
  expect((await changed.setup.linkTool('visor')).skill).toContain('left it as it is');
  expect(await readFile(changed.skill, 'utf8')).toBe('changed');
});

test('visor is still linked when its skill cannot be written', async () => {
  const { home, tools, setup, skillsRoot } = await open();

  await mkdir(join(home, '.agents'));
  await writeFile(skillsRoot, 'a file, not a folder');
  expect((await setup.linkTool('visor')).skill).toStartWith("Couldn't add the visor-cli skill");
  expect(await readlink(join(home, '.local/bin/visor'))).toBe(join(tools, 'visor'));
});

test('setup offers only the skills the default workflow reads for pull requests', async () => {
  const { setup } = await open();
  const names = ({ skills }: { skills: { name: string }[] }) => skills.map(({ name }) => name);
  const offered = ['merge-conflict', 'pr-babysit', 'pr-description'];

  expect(names(await setup.offeredSkills())).toEqual(offered);
  expect(names(await setup.bundledSkills())).toEqual([...offered, 'visor-cli']);
  expect(names(await setup.installSkills(['visor-cli']))).toEqual(offered);
  expect((await setup.bundledSkills()).skills.at(-1)).toMatchObject({ installed: true });
});
