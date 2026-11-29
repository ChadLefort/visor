import { expect, test } from 'bun:test';

import { sniffImageType } from './sniff';

const bytes = (...parts: (string | number[])[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === 'string' ? [...new TextEncoder().encode(part)] : part,
    ),
  );

test('reads a picture type from its first bytes', () => {
  expect(sniffImageType(bytes([0x89], 'PNG\r\n\u001a\n'))).toBe('image/png');
  expect(sniffImageType(bytes([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
  expect(sniffImageType(bytes('GIF87a'))).toBe('image/gif');
  expect(sniffImageType(bytes('GIF89a'))).toBe('image/gif');
  expect(sniffImageType(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8 '))).toBe('image/webp');
  expect(sniffImageType(bytes([0, 0, 1, 0, 1, 0]))).toBe('image/x-icon');
});

test('anything else, or too little, is not a picture', () => {
  for (const value of [
    bytes(),
    bytes([0x89], 'PNG'),
    bytes('GIF88a'),
    bytes('RIFF', [0, 0, 0, 0], 'WAVE'),
    bytes('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  ]) {
    expect(sniffImageType(value)).toBeUndefined();
  }
});
