import { expect, test } from 'bun:test';

import { cliColors } from '@visor/cli-shared/theme/colors';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';

import { terminalSpans } from './terminal-spans';

const hex = cliColors(BUILT_IN_THEMES[0]);

const read = (text: string) => terminalSpans(text, hex);

test("gives a command's own colors the theme's", () => {
  expect(read('\u001b[32mok\u001b[0m 3 pass')).toEqual([
    { text: 'ok', color: hex.success },
    { text: ' 3 pass' },
  ]);
  expect(read('\u001b[1;91mfail\u001b[22m here')).toEqual([
    { text: 'fail', bold: true, color: hex.error },
    { text: ' here', bold: false, dim: false, color: hex.error },
  ]);
});

test('reads indexed and exact colors, and skips backgrounds without losing what follows', () => {
  expect(read('\u001b[38;5;208ma\u001b[38;2;1;2;3mb')).toEqual([
    { text: 'a', color: '#ff8700' },
    { text: 'b', color: '#010203' },
  ]);
  expect(read('\u001b[38;5;300mx')[0]?.color).toMatch(/^#[0-9a-f]{6}$/);
  expect(read('\u001b[48;5;31;3mc')).toEqual([{ text: 'c', italic: true }]);
});

test('leaves out links, titles and cursor moves', () => {
  expect(read('\u001b]8;;https://visor.test\u0007docs\u001b]8;;\u0007 \u001b[2Kdone')).toEqual([
    { text: 'docs done' },
  ]);
});

test('keeps a color going over a line break', () => {
  expect(read('\u001b[33mone\ntwo')).toEqual([{ text: 'one\ntwo', color: hex.warn }]);
});
