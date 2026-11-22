import { describe, expect, test } from 'bun:test';

import { networkHostname, SHORT_NAME, shortNameFrom, shortNameOf } from './network-names';

describe('network names', () => {
  test('the longest short name still makes a one-label .local name', () => {
    const longest = 'a'.repeat(57);

    expect(SHORT_NAME.test(longest)).toBe(true);
    expect(SHORT_NAME.test(`${longest}a`)).toBe(false);
    expect(networkHostname(longest).split('.')[0]).toHaveLength(63);
    expect(shortNameFrom('x'.repeat(80))).toBe('x'.repeat(57));
  });

  test('a short name has letters or numbers at both ends', () => {
    expect(SHORT_NAME.test('lab2')).toBe(true);
    expect(SHORT_NAME.test('-lab2')).toBe(false);
    expect(SHORT_NAME.test('lab2-')).toBe(false);
    expect(SHORT_NAME.test('Lab2')).toBe(false);
  });

  test('reads the short name back out of a visor-<name>.local name only', () => {
    expect(shortNameOf('visor-studio.local')).toBe('studio');
    expect(shortNameOf('visor.local')).toBeUndefined();
    expect(shortNameOf('studio.local')).toBeUndefined();
    expect(shortNameOf('visor-studio.example.com')).toBeUndefined();
  });
});
