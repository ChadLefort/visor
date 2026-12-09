import { expect, it } from 'bun:test';

import { parseSkillBlock, parseSkillCommand, skillBlock, skillCommand } from './skill-block';

const skill = {
  name: 'pr-babysit',
  filePath: '/s/pr-babysit/SKILL.md',
  baseDir: '/s/pr-babysit',
};

it('reads an expanded skill command back as the skill and the request', () => {
  expect(parseSkillBlock(skillBlock(skill, '# Babysit', 'watch PR 12'))).toEqual({
    name: 'pr-babysit',
    location: '/s/pr-babysit/SKILL.md',
    body: 'References are relative to /s/pr-babysit.\n\n# Babysit',
    request: 'watch PR 12',
  });
  expect(parseSkillBlock(skillBlock(skill, '# Babysit'))?.request).toBe('');
  expect(parseSkillBlock('plain message')).toBeUndefined();
});

it('writes the slash command with the request only when there is one', () => {
  expect(skillCommand('pr-babysit', 'watch PR 12')).toBe('/skill:pr-babysit watch PR 12');
  expect(skillCommand('pr-babysit')).toBe('/skill:pr-babysit');
});

it('reads a slash command back only when the message starts with it', () => {
  expect(parseSkillCommand(skillCommand('pr-babysit', 'watch PR 12'))).toEqual({
    name: 'pr-babysit',
    request: 'watch PR 12',
  });
  expect(parseSkillCommand(`  ${skillCommand('pr-babysit')}\n`)).toEqual({
    name: 'pr-babysit',
    request: '',
  });
  expect(parseSkillCommand('use /skill:pr-babysit')).toBeUndefined();
  expect(parseSkillCommand('/skill: watch')).toBeUndefined();
});
