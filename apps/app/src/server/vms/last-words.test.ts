import { expect, it } from 'bun:test';

import { lastWords } from './last-words';

it('says the line that names the error, not the summary printed after it', () => {
  const printed = [
    'MigrationError: Migration Encrypt (up) failed: Missing ENCRYPTION_KEY in environment',
    '    at async Umzug.runCommand (/work/umzug.ts:210:14)',
    'Failed tasks:',
    'Run duration:      1.3s',
    'Recoverable time:  <1ms',
  ];

  expect(lastWords(printed.join('\n'))).toBe(`${printed[0]}.`);
});

it('says the last lines when none names an error', () => {
  expect(lastWords('one\ntwo\nthree\nfour')).toBe('two three four.');
});
