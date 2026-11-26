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

test('flags common words with trivial suffixes, leetspeak, and repetitions as weak', () => {
  expect(scorePassword('Password123!').level).toBe(1);
  expect(scorePassword('P@ssw0rd2026!').level).toBe(1);
  expect(scorePassword('passwordpassword').level).toBe(1);
  expect(scorePassword('visor2026!!!').level).toBe(1);
  expect(scorePassword('letmein12345').level).toBe(1);
  expect(scorePassword('welcome-admin').level).toBe(1);
});

test('flags disallowed owner terms, repeats, and sequences as weak', () => {
  expect(scorePassword('chad-is-awesome-99', ['chad']).level).toBe(1);
  expect(scorePassword('lefort-garden-lantern', ['Chad Lefort']).level).toBe(1);
  expect(scorePassword('ch@d-lantern-meadow', ['chad.lefort@example.com']).level).toBe(1);
  expect(scorePassword('aaaaabbbbbccccc').level).toBe(1);
  expect(scorePassword('my-1234-secret-pass').level).toBe(1);
  expect(scorePassword('abcdefghijkl').level).toBe(1);
  expect(scorePassword('my-qwerty-passphrase').level).toBe(1);
  expect(scorePassword('849201748291').level).toBe(1);
});

test('scores length and passphrases per NIST SP 800-63B without rewarding character-class mixing', () => {
  // Character-class mixing alone does not promote a short password to Strong.
  expect(scorePassword('correcthorse1').level).toBe(2);
  expect(scorePassword('CorrectHorse1').level).toBe(2);
  // Lowercase-only passwords are not penalized below Fair.
  expect(scorePassword('myvelvetgarden').level).toBe(2);
  // Multi-word and long lowercase passphrases score Strong / Very strong without symbols.
  expect(scorePassword('amber velvet canyon').level).toBe(3);
  expect(scorePassword('longlowercasephrase').level).toBe(3);
  expect(scorePassword('correct horse battery staple').level).toBe(4);
  expect(scorePassword('Tr0ub4dor&ExtraLong!').level).toBe(4);
});
