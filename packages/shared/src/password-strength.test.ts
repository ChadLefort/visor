import { expect, test } from 'bun:test';

import { scorePassword } from './password-strength';

test('scores short passwords as level 0 with remaining character hint', () => {
  expect(scorePassword('')).toEqual({ level: 0, label: 'Enter a password' });
  expect(scorePassword('short123')).toEqual({
    level: 0,
    label: 'Too short',
    hint: 'Add 4 more characters.',
  });
  expect(scorePassword('12345678901')).toEqual({
    level: 0,
    label: 'Too short',
    hint: 'Add 1 more character.',
  });
});

test('flags disallowed owner terms, repeats, and sequences as weak', () => {
  expect(scorePassword('chad-is-awesome-99', ['chad']).level).toBe(1);
  expect(scorePassword('aaaaabbbbbccccc').level).toBe(1);
  expect(scorePassword('my-1234-secret-pass').level).toBe(1);
  expect(scorePassword('abcdefghijkl').level).toBe(1);
});

test('rewards length, mixed classes, and multi-word passphrases', () => {
  expect(scorePassword('correcthorse1').level).toBe(2);
  expect(scorePassword('CorrectHorse1').level).toBe(3);
  expect(scorePassword('correct horse battery staple').level).toBe(4);
  expect(scorePassword('Tr0ub4dor&ExtraLong!').level).toBe(4);
});
