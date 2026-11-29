import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

import { Ghostty } from 'ghostty-web';

import { TERMINAL_RESET } from './terminal-reset';

const WASM = fileURLToPath(
  new URL('../../../../../node_modules/ghostty-web/ghostty-vt.wasm', import.meta.url),
);

// What zsh sends for a prompt: its end-of-line mark, spaces to the edge, then the prompt itself.
const PROMPT = `\u001b[7m%\u001b[27m${' '.repeat(136)}\r \r\r\u001b[Jowner@host demo % \u001b[K`;

const openTerminal = async () => {
  const ghostty = await Ghostty.load(WASM);

  return ghostty.createTerminal(137, 14);
};

const firstRow = (terminal: Awaited<ReturnType<typeof openTerminal>>) => {
  terminal.update();

  const { cols } = terminal.getDimensions();

  return terminal
    .getViewport()
    .slice(0, cols)
    .map((cell) => String.fromCodePoint(cell.codepoint || 32))
    .join('')
    .trimEnd();
};

test('a reconnect’s reset leaves real text through a resize', async () => {
  const terminal = await openTerminal();

  terminal.write('before the reconnect\r\n');
  terminal.write(TERMINAL_RESET);
  terminal.write(PROMPT);
  terminal.resize(166, 52);

  expect(firstRow(terminal)).toBe('owner@host demo %');
  terminal.free();
});

test('a reconnect’s reset clears the scrollback and leaves the alternate screen', async () => {
  const terminal = await openTerminal();

  for (let line = 0; line < 40; line += 1) terminal.write(`old line ${line}\r\n`);

  expect(terminal.getScrollbackLength()).toBeGreaterThan(0);
  terminal.write('\u001b[?1049h');
  expect(terminal.isAlternateScreen()).toBe(true);

  terminal.write(TERMINAL_RESET);

  expect(terminal.isAlternateScreen()).toBe(false);
  expect(terminal.getScrollbackLength()).toBe(0);
  terminal.free();
});
