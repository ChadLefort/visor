import { expect, it } from 'bun:test';

import { toolPresentation } from '@visor/shared/transcript/tool-presentation';
import * as yaml from 'yaml';

import { skillReader } from './skill-presentation';

const readSkill = skillReader(yaml);

it('extracts bounded leading YAML metadata without treating it as Markdown', () => {
  const document =
    '---\nname: jira\ndescription: >-\n  Read and update Jira.\n  Preserve operator approval.\nmetadata:\n  author: local\n---\n# Jira\n\nUse the documented CLI.';

  expect(readSkill(document, 'jira/SKILL.md')).toEqual({
    name: 'jira',
    description: 'Read and update Jira. Preserve operator approval.',
    body: '# Jira\n\nUse the documented CLI.',
  });

  const activity = toolPresentation(
    'read',
    JSON.stringify({ path: 'jira/SKILL.md' }),
    JSON.stringify([{ type: 'text', text: document }]),
    false,
    undefined,
    readSkill,
  );

  expect(activity.subject).toBe('jira');
  expect(activity.skill?.description).toBe('Read and update Jira. Preserve operator approval.');
  expect(activity.text).toBe('# Jira\n\nUse the documented CLI.');
  expect(activity.skill?.name).toBe('jira');

  expect(
    toolPresentation(
      'read',
      JSON.stringify({ path: 'jira/SKILL.md' }),
      JSON.stringify([{ type: 'text', text: document }]),
      false,
      undefined,
      readSkill,
      false,
    ).subject,
  ).toBe('jira');
  expect(toolPresentation('read', '', document, false, undefined, readSkill).skill).toBeUndefined();
});

it('takes a skill pi would load, naming one without a name after its folder', () => {
  expect(readSkill('---\ndescription: Read Jira.\n---\nBody', 'skills/jira/SKILL.md')).toEqual({
    name: 'jira',
    description: 'Read Jira.',
    body: 'Body',
  });
  expect(readSkill('---\nname: jira\n---\nBody', 'jira/SKILL.md')).toBeUndefined();
  expect(
    readSkill("---\nname: jira\ndescription: ' '\n---\nBody", 'jira/SKILL.md'),
  ).toBeUndefined();
});

it('preserves malformed, non-leading, unsupported or oversized frontmatter as ordinary output', () => {
  for (const text of [
    '# Example\n---\nname: jira\ndescription: Read Jira.\n---\nBody',
    '---\nname: jira\nname: duplicate\ndescription: Read Jira.\n---\nBody',
    '---\nname: !!js/function evil\ndescription: Read Jira.\n---\nBody',
    '---\nname: jira\ndescription: *missing\n---\nBody',
    `---\nname: jira\ndescription: ${'x'.repeat(17_000)}\n---\nBody`,
    '---\nname: jira\ndescription: Read Jira.\nno closing delimiter',
  ]) {
    expect(readSkill(text, 'jira/SKILL.md')).toBeUndefined();
  }

  expect(
    readSkill(
      '---\r\nname: jira\r\ndescription: "Issue management"\r\n---\r\n# Body',
      'jira/SKILL.md',
    )?.body,
  ).toBe('# Body');
});
