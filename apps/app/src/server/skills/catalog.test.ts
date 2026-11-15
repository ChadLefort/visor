import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PromptInput } from '@earendil-works/pi-durable';

import { defaultSettings } from '@/server/settings/settings';

import { createSkillsExtension, expandSkillCommand, readSkills, skillInfo } from './catalog';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const skillsFolder = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-skills-'));

  roots.push(root);

  for (const [name, extra] of [
    ['pr-description', ''],
    ['bug-hunter', 'disable-model-invocation: true\n'],
    ['docs-cli', ''],
  ]) {
    await mkdir(join(root, name));
    await writeFile(
      join(root, name, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Use ${name} for its task.\n${extra}---\n\n# ${name}\n`,
    );
  }

  return root;
};

const render = async (root: string, disabledSkills: string[], tools: string[]) => {
  const [section] =
    createSkillsExtension(async () => ({
      ...defaultSettings(),
      skillsRoot: root,
      disabledSkills,
    })).sections ?? [];

  const input = { agent: { tools: tools.map((name) => ({ name })) } } as unknown as PromptInput;

  return section?.render(input, BACKGROUND_CONTEXT);
};

it('lists the skills folder in name order with manual-only skills marked', async () => {
  const root = await skillsFolder();

  expect(readSkills(root).map((skill) => skillInfo(skill))).toEqual([
    {
      name: 'bug-hunter',
      description: 'Use bug-hunter for its task.',
      path: join(root, 'bug-hunter/SKILL.md'),
      manualOnly: true,
      bundled: false,
      // Kept out of the list, so it costs nothing.
      tokens: 0,
    },
    expect.objectContaining({ name: 'docs-cli', manualOnly: false }),
    expect.objectContaining({ name: 'pr-description', manualOnly: false }),
  ]);
});

it('shows agents the skills left on, with where to read them', async () => {
  const root = await skillsFolder();
  const text = await render(root, ['docs-cli'], ['read', 'bash']);

  expect(text).toContain('<name>pr-description</name>');
  expect(text).toContain(join(root, 'pr-description/SKILL.md'));
  expect(text).not.toContain('docs-cli');
  expect(text).not.toContain('bug-hunter');
  expect(text).toContain('Use the read tool');
  expect(await render(root, [], ['bash'])).not.toContain('Use the read tool');
  expect(await render(root, ['docs-cli', 'pr-description'], ['read'])).toBeUndefined();
});

it("expands /skill:name into the skill's text and the request, as Visor does", async () => {
  const root = await skillsFolder();
  const text = expandSkillCommand('/skill:bug-hunter find the 500s', root);

  expect(text).toBe(
    `<skill name="bug-hunter" location="${join(root, 'bug-hunter/SKILL.md')}">\nReferences are relative to ${join(root, 'bug-hunter')}.\n\n# bug-hunter\n</skill>\n\nfind the 500s`,
  );
  expect(expandSkillCommand('/skill:docs-cli', root)).toEndWith('# docs-cli\n</skill>');
  expect(expandSkillCommand('/skill:missing help', root)).toBe('/skill:missing help');
  expect(expandSkillCommand('use /skill:docs-cli', root)).toBe('use /skill:docs-cli');
});
