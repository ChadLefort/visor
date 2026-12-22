import { expect, test } from 'bun:test';

import { matchingCommands, parseCommand } from './slash-commands';
import type { SlashCommand } from './slash-commands';
import fixtures from './slash-commands.fixtures.json';

test.each(fixtures.cases)('lists the commands matching %p', ({ content, matches }) => {
  expect(matchingCommands(fixtures.commands, content).map(({ name }) => name)).toEqual(matches);
});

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

test('runs the command typed, keeping the rest as its argument', () => {
  expect(parseCommand(commands, '/skill:pr-description short please')).toMatchObject({
    command: { name: 'skill:pr-description' },
    argument: 'short please',
  });
  expect(parseCommand(commands, '/review')?.command.description).toBe('Review my changes');
  expect(parseCommand(commands, '$review the API')).toBeUndefined();
});
