import { expect, test } from 'bun:test';

import { bearerKey, bearerMatches, hashKey, keyMatches } from './key-hash';

test('key digests use SHA-256 hex without trimming the secret', () => {
  const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';

  expect(hashKey('abc')).toBe(expected);
  expect(hashKey(' abc')).not.toBe(expected);
});

test('stored key verification rejects missing, incorrect and different-length hashes', () => {
  const key = 'vsv_test';

  expect(bearerMatches(`Bearer ${key}`, hashKey(key))).toBe(true);
  expect(bearerMatches(`Bearer ${key}`, hashKey(key).toUpperCase())).toBe(true);
  expect(bearerMatches(null, hashKey(key))).toBe(false);

  for (const hash of [undefined, '', 'bad', '00', hashKey('another')]) {
    expect(bearerMatches(`Bearer ${key}`, hash)).toBe(false);
  }
});

test('bearer parsing keeps exact scheme and single non-whitespace token rules', () => {
  expect(bearerKey('Bearer abc')).toBe('abc');

  for (const header of [
    null,
    '',
    'bearer abc',
    'Bearer  abc',
    'Bearer abc def',
    'Bearer abc ',
    'Basic abc',
  ]) {
    expect(bearerKey(header)).toBeUndefined();
  }

  expect(keyMatches(hashKey('abc'), 'abc')).toBe(true);
  expect(keyMatches('bad', 'abc')).toBe(false);
});
