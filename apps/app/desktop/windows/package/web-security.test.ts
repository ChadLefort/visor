import { expect, test } from 'bun:test';

import { withWebSecurity } from './web-security';

const library = (switches: string) =>
  Buffer.concat([
    Buffer.from('MZ before, and --disable-web-security for CEF'),
    Buffer.from(switches, 'utf16le'),
    Buffer.from('after'),
  ]);

test('takes the switch out of what WebView2 starts with, and changes nothing else', () => {
  const built = library('--allow-insecure-localhost --disable-web-security');

  expect(Buffer.from(withWebSecurity(built))).toEqual(
    library(`--allow-insecure-localhost ${' '.repeat(22)}`),
  );
});

test.each([
  ['has lost the switch', '--allow-insecure-localhost'],
  ['has it twice', '--disable-web-security --disable-web-security'],
])('refuses a library that %s', (_, switches) => {
  expect(() => withWebSecurity(library(switches))).toThrow('exactly once');
});
