import { expect, it } from 'bun:test';

import { matchingCommands, parseCommand } from './slash-commands';
import type { SlashCommand } from './slash-commands';

const commands: SlashCommand[] = [
  { name: 'todo', description: 'Add a todo', argument: '<text>', run: () => {} },
  {
    name: 'skill:pr-description',
    description: 'Write a PR description',
    argument: '[request]',
    searchOnly: true,
    run: () => {},
  },
];

it('lists skills only once part of their name is typed', () => {
  expect(matchingCommands(commands, '/').map((command) => command.name)).toEqual(['todo']);
  expect(matchingCommands(commands, '/pr-d').map((command) => command.name)).toEqual([
    'skill:pr-description',
  ]);
  expect(parseCommand(commands, '/skill:pr-description short please')).toMatchObject({
    command: { name: 'skill:pr-description' },
    argument: 'short please',
  });
});
