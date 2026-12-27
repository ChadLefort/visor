import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defaultSettings } from '~/server/settings/settings';

import { createCapabilitiesReader } from './capabilities';
import { bundledSkillManager } from './skills.fixture';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const skillsDirectory = async (names: string[]) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-capabilities-'));

  roots.push(root);

  for (const name of names) {
    await mkdir(join(root, name));
    await writeFile(
      join(root, name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Use ${name} for its task.\n---\n\n# ${name}\n`,
    );
  }

  return root;
};

const read = async (bundled: string | undefined) => {
  const owner = await skillsDirectory(['pr-description', 'unslop']);

  const capabilities = createCapabilitiesReader(
    {
      tools: { extensions: [], mcp: { info: () => [] } },
      readSettings: async () => ({ ...defaultSettings(), skillsRoot: owner }),
    },
    bundledSkillManager(bundled).check,
  );

  return (await capabilities()).skills.map(({ name, bundled: carried }) => [name, carried]);
};

it("marks the owner's skills the app carries by name as bundled", async () => {
  expect(await read(await skillsDirectory(['pr-description', 'merge-conflict']))).toEqual([
    ['pr-description', true],
    ['unslop', false],
  ]);
});

it('checks the bundled skills once while the skills stay as they were, and again once one changes', async () => {
  const owner = await skillsDirectory(['pr-description']);
  let checks = 0;

  const capabilities = createCapabilitiesReader(
    {
      tools: { extensions: [], mcp: { info: () => [] } },
      readSettings: async () => ({ ...defaultSettings(), skillsRoot: owner }),
    },
    async (folder) => {
      checks++;

      return { folder, skills: [] };
    },
  );

  await capabilities();
  await capabilities();
  expect(checks).toBe(1);

  await mkdir(join(owner, 'unslop'));
  await writeFile(join(owner, 'unslop', 'SKILL.md'), '---\nname: unslop\ndescription: New.\n---\n');

  expect((await capabilities()).skills.map(({ name }) => name)).toEqual([
    'pr-description',
    'unslop',
  ]);
  expect(checks).toBe(2);
});

it('marks none bundled when the app carries no skills, as in a checkout', async () => {
  expect(await read(undefined)).toEqual([
    ['pr-description', false],
    ['unslop', false],
  ]);
});
