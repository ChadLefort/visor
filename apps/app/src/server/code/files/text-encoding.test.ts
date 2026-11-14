import { expect, it } from 'bun:test';

import { decodeFileText } from './text-encoding';

const bytes = (...values: number[]) => new Uint8Array(values);

it('leaves UTF-8 unnamed, with or without its mark', () => {
  expect(decodeFileText(new TextEncoder().encode('héllo'))).toEqual({ text: 'héllo' });
  expect(decodeFileText(bytes(0xef, 0xbb, 0xbf, 0x68, 0x69))).toEqual({ text: 'hi' });
});

it('reads UTF-16 by its mark, NULs and all', () => {
  expect(decodeFileText(bytes(0xff, 0xfe, 0x68, 0, 0xe9, 0))).toEqual({
    text: 'hé',
    encoding: 'UTF-16 LE',
  });
  expect(decodeFileText(bytes(0xfe, 0xff, 0, 0x68, 0, 0xe9))).toEqual({
    text: 'hé',
    encoding: 'UTF-16 BE',
  });
});

it('takes what isn’t UTF-8 and has no NULs for Windows-1252', () => {
  expect(decodeFileText(bytes(0x93, 0x63, 0x61, 0x66, 0xe9, 0x94))).toEqual({
    text: '“café”',
    encoding: 'Windows-1252',
  });
});

it('calls anything with a NUL binary, even past where it first looks', () => {
  expect(decodeFileText(bytes(0x68, 0, 0x69))).toBeUndefined();

  const late = new Uint8Array(20_000).fill(0xe9);

  late[15_000] = 0;
  expect(decodeFileText(late)).toBeUndefined();
  // UTF-32's mark begins like UTF-16's, and nothing here reads it.
  expect(decodeFileText(bytes(0xff, 0xfe, 0, 0, 0x68, 0, 0, 0))).toBeUndefined();
});
