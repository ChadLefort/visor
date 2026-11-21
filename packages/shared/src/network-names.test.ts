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
    expect(SHORT_NAME.test('m3')).toBe(true);
    expect(SHORT_NAME.test('-m3')).toBe(false);
    expect(SHORT_NAME.test('m3-')).toBe(false);
    expect(SHORT_NAME.test('M3')).toBe(false);
  });

  test('reads the short name back out of a visor-<name>.local name only', () => {
    expect(shortNameOf('visor-cake.local')).toBe('cake');
    expect(shortNameOf('visor.local')).toBeUndefined();
    expect(shortNameOf('cake.local')).toBeUndefined();
    expect(shortNameOf('visor-cake.example.com')).toBeUndefined();
  });
});
