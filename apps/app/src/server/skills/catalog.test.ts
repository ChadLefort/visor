import { afterEach, expect, it } from 'bun:test';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { parseSkillBlock as piSkillBlock } from '@earendil-works/pi-coding-agent';
import type { PromptInput } from '@earendil-works/pi-durable';
import { parseSkillBlock } from '@visor/shared/skills/skill-block';

import { defaultSettings } from '~/server/settings/settings';

import {
  createSkillsExtension,
  expandSkillCommand,
  readSkills,
  setSkillSlashOnly,
  skillInfo,
} from './catalog';

const roots: string[] = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

const skillsDirectory = async () => {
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

it('lists the skills directory in name order with manual-only skills marked', async () => {
  const root = await skillsDirectory();

  expect(await Promise.all((await readSkills(root)).map((skill) => skillInfo(skill)))).toEqual([
    {
      name: 'bug-hunter',
      description: 'Use bug-hunter for its task.',
      path: join(root, 'bug-hunter/SKILL.md'),
      manualOnly: true,
      bundled: false,
      tokens: 0,
    },
    expect.objectContaining({ name: 'docs-cli', manualOnly: false }),
    expect.objectContaining({ name: 'pr-description', manualOnly: false }),
  ]);
});

it('shows agents the skills left on, with where to read them', async () => {
  const root = await skillsDirectory();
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
  const root = await skillsDirectory();
  const text = await expandSkillCommand('/skill:bug-hunter find the 500s', root);

  expect(text).toBe(
    `<skill name="bug-hunter" location="${join(root, 'bug-hunter/SKILL.md')}">\nReferences are relative to ${join(root, 'bug-hunter')}.\n\n# bug-hunter\n</skill>\n\nfind the 500s`,
  );
  expect(await expandSkillCommand('/skill:docs-cli', root)).toEndWith('# docs-cli\n</skill>');
  expect(await expandSkillCommand('/skill:missing help', root)).toBe('/skill:missing help');
  expect(await expandSkillCommand('use /skill:docs-cli', root)).toBe('use /skill:docs-cli');
});

it('reads an expanded command back the way pi does', async () => {
  const root = await skillsDirectory();

  for (const command of ['/skill:bug-hunter find the 500s', '/skill:docs-cli']) {
    const text = await expandSkillCommand(command, root);
    const pi = piSkillBlock(text);

    expect(pi).not.toBeNull();
    expect(parseSkillBlock(text)).toEqual({
      name: pi?.name ?? '',
      location: pi?.location ?? '',
      body: pi?.content ?? '',
      request: pi?.userMessage ?? '',
    });
  }
});

it("sets and clears a skill's slash-only field in its own file, and leaves the rest as written", async () => {
  const root = await skillsDirectory();
  const file = join(root, 'docs-cli/SKILL.md');
  const before = await readFile(file, 'utf8');

  await setSkillSlashOnly(root, 'docs-cli', true);
  expect(await readFile(file, 'utf8')).toBe(
    before.replace('---\n\n# docs-cli', 'disable-model-invocation: true\n---\n\n# docs-cli'),
  );
  expect(
    (await readSkills(root)).find((skill) => skill.name === 'docs-cli')?.disableModelInvocation,
  ).toBe(true);
  await setSkillSlashOnly(root, 'docs-cli', true);
  expect((await readFile(file, 'utf8')).match(/disable-model-invocation/gu)).toHaveLength(1);

  await setSkillSlashOnly(root, 'docs-cli', false);
  expect(await readFile(file, 'utf8')).toBe(before);

  await setSkillSlashOnly(root, 'bug-hunter', false);
  expect(await render(root, [], ['read'])).toContain('<name>bug-hunter</name>');

  await expect(setSkillSlashOnly(root, 'missing', true)).rejects.toThrow(
    'No skill is named missing.',
  );
});

it("clears the field however its line is spaced, and puts back a file it can't change", async () => {
  const root = await skillsDirectory();
  const file = join(root, 'docs-cli/SKILL.md');
  const head = '---\nname: docs-cli\ndescription: Use it.\n';
  const rest = '---\n\n# docs-cli\n';

  await writeFile(file, `${head}disable-model-invocation : true\n${rest}`);
  await setSkillSlashOnly(root, 'docs-cli', false);
  expect(await readFile(file, 'utf8')).toBe(`${head}${rest}`);

  // Quoted as a key, the field isn't a line this edits, so the file is left exactly as it was.
  const quoted = `${head}"disable-model-invocation": true\n${rest}`;

  await writeFile(file, quoted);
  await expect(setSkillSlashOnly(root, 'docs-cli', false)).rejects.toThrow(
    "in a way Visor can't change",
  );
  expect(await readFile(file, 'utf8')).toBe(quoted);
});

it('lists a skill added, edited or removed since an earlier read', async () => {
  const root = await skillsDirectory();

  const names = async () =>
    (await readSkills(root)).map(({ name, description }) => [name, description]);

  expect(await names()).toHaveLength(3);

  await mkdir(join(root, 'unslop'));
  await writeFile(join(root, 'unslop', 'SKILL.md'), '---\nname: unslop\ndescription: New.\n---\n');
  await writeFile(
    join(root, 'docs-cli', 'SKILL.md'),
    '---\nname: docs-cli\ndescription: Edited.\n---\n',
  );
  await rm(join(root, 'bug-hunter'), { recursive: true });

  expect(await names()).toEqual([
    ['docs-cli', 'Edited.'],
    ['pr-description', 'Use pr-description for its task.'],
    ['unslop', 'New.'],
  ]);
});
