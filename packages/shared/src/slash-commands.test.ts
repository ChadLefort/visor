import { expect, test } from 'bun:test';

import { matchingCommands } from './slash-commands';
import fixtures from './slash-commands.fixtures.json';

test.each(fixtures.cases)('lists the commands matching %p', ({ content, matches }) => {
  expect(matchingCommands(fixtures.commands, content).map(({ name }) => name)).toEqual(matches);
});
