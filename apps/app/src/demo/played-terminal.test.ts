import { expect, it } from 'bun:test';
import { stripVTControlCharacters } from 'node:util';

import { eventually } from '@visor/testing/eventually.fixture';

import { createPlayedTerminal } from './played-terminal';

it('shows what is typed, then plays the recorded test run to its prompt', async () => {
  let screen = '';

  const terminal = createPlayedTerminal((text) => {
    screen += text;
  });

  terminal.start();
  terminal.type('bun tesr\u007ft\r');

  const shown = await eventually(async () => {
    const text = stripVTControlCharacters(screen);

    return text.split('❯').length === 3 ? text : undefined;
  });

  expect(shown).toContain('❯ bun tesr\b \bt\r\n');
  expect(shown).toContain('6 pass');
});
