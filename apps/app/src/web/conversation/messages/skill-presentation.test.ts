import { expect, it } from 'bun:test';

import * as yaml from 'yaml';

import { toolPresentation } from '../presentation';
import { skillDocument, skillInvocation } from './skill-presentation';

it('extracts bounded leading YAML metadata without treating it as Markdown', () => {
  const document =
    '---\nname: jira\ndescription: >-\n  Read and update Jira.\n  Preserve operator approval.\nmetadata:\n  author: local\n---\n# Jira\n\nUse the documented CLI.';

  expect(skillDocument(document, yaml)).toEqual({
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

  // Folded, the heading still names the skill.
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

it('preserves malformed, non-leading, unsupported or oversized frontmatter as ordinary output', () => {
  for (const text of [
    '# Example\n---\nname: jira\n---\nBody',
    '---\nname: [not, scalar]\n---\nBody',
    '---\nname: jira\nname: duplicate\n---\nBody',
    '---\nname: !!js/function evil\n---\nBody',
    '---\nname: jira\ndescription: *missing\n---\nBody',
    `---\nname: jira\ndescription: ${'x'.repeat(17_000)}\n---\nBody`,
    '---\nname: jira\nno closing delimiter',
  ]) {
    expect(skillDocument(text, yaml)).toBeUndefined();
  }

  expect(
    skillDocument('---\r\nname: jira\r\ndescription: "Issue management"\r\n---\r\n# Body', yaml)
      ?.body,
  ).toBe('# Body');
});

it('reads an expanded skill command as the skill and the request', () => {
  const text =
    '<skill name="pr-babysit" location="/s/pr-babysit/SKILL.md">\nReferences are relative to /s/pr-babysit.\n\n# Babysit\n</skill>\n\nwatch PR 12';

  expect(skillInvocation(text)).toEqual({
    name: 'pr-babysit',
    location: '/s/pr-babysit/SKILL.md',
    body: 'References are relative to /s/pr-babysit.\n\n# Babysit',
    request: 'watch PR 12',
  });
  expect(skillInvocation('plain message')).toBeUndefined();
});
