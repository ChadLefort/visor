import { expect, it } from 'bun:test';

import { parseCommand } from './slash-commands';
import type { SlashCommand } from './slash-commands';

const commands: SlashCommand[] = [
  { name: 'review', description: 'Review my changes', run: () => {} },
  {
    name: 'review',
    description: 'Review like the team does',
    typed: '$review',
    argument: '[request]',
    run: () => {},
  },
  {
    name: 'skill:pr-description',
    description: 'Write a PR description',
    argument: '[request]',
    run: () => {},
  },
];

it('runs the command typed, keeping the rest as its argument', () => {
  expect(parseCommand(commands, '/skill:pr-description short please')).toMatchObject({
    command: { name: 'skill:pr-description' },
    argument: 'short please',
  });
  expect(parseCommand(commands, '/review')?.command.description).toBe('Review my changes');
  expect(parseCommand(commands, '$review the API')).toBeUndefined();
});
