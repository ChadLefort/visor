import { expect, it } from 'bun:test';

import * as yaml from 'yaml';

import { toolPresentation } from '../presentation';
import { skillDocument } from './skill-presentation';

it('extracts bounded leading YAML metadata without treating it as Markdown', () => {
  const document =
    '---\nname: jira\ndescription: >-\n  Read and update Jira.\n  Preserve operator approval.\nmetadata:\n  author: local\n---\n# Jira\n\nUse the documented CLI.';

  expect(skillDocument(document, 'jira/SKILL.md', yaml)).toEqual({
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
    yaml,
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
      yaml,
      false,
    ).subject,
  ).toBe('jira');
  expect(toolPresentation('read', '', document, false, undefined, yaml).skill).toBeUndefined();
});

it('takes a skill pi would load, naming one without a name after its folder', () => {
  expect(
    skillDocument('---\ndescription: Read Jira.\n---\nBody', 'skills/jira/SKILL.md', yaml),
  ).toEqual({ name: 'jira', description: 'Read Jira.', body: 'Body' });
  expect(skillDocument('---\nname: jira\n---\nBody', 'jira/SKILL.md', yaml)).toBeUndefined();
  expect(
    skillDocument("---\nname: jira\ndescription: ' '\n---\nBody", 'jira/SKILL.md', yaml),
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
    expect(skillDocument(text, 'jira/SKILL.md', yaml)).toBeUndefined();
  }

  expect(
    skillDocument(
      '---\r\nname: jira\r\ndescription: "Issue management"\r\n---\r\n# Body',
      'jira/SKILL.md',
      yaml,
    )?.body,
  ).toBe('# Body');
});
