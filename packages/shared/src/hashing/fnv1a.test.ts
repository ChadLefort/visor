import { expect, it } from 'bun:test';

import { fnv1a } from './fnv1a';

it('hashes the empty text to the FNV offset basis', () => {
  expect(fnv1a('')).toBe(0x81_1c_9d_c5);
});

it('tells apart characters that share a UTF-16 high surrogate', () => {
  expect(fnv1a('😀')).not.toBe(fnv1a('😁'));
});
