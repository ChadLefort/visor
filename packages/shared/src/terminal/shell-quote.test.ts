import { expect, test } from 'bun:test';

import { shellWord, singleQuote } from './shell-quote';

test('a quoted value reads back exactly in a shell', async () => {
  // Harmless if the quoting ever fails: what gets through only prints, and the output shows it.
  const value = `it's $HOME "and" \`this\` \\ ; printf INJECTED`;

  expect(singleQuote("it's")).toBe(`'it'\\''s'`);
  expect(singleQuote('')).toBe("''");
  expect(await Bun.$`/bin/sh -c ${`printf %s ${singleQuote(value)}`}`.text()).toBe(value);
});

test('a shell word stays bare until something in it needs quoting', () => {
  expect(shellWord('visor')).toBe('visor');
  expect(shellWord('/tmp/a-b_c.d/e=f:g,h@i%j+k')).toBe('/tmp/a-b_c.d/e=f:g,h@i%j+k');
  expect(shellWord('two words')).toBe("'two words'");
  expect(shellWord('')).toBe("''");
});
