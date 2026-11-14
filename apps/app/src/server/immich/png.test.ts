import { expect, test } from 'bun:test';
import { deflateSync } from 'node:zlib';

import { decodePng } from './png';
import { encodePng, paint } from './png.fixture';

const gradient = paint(23, 17, (x, y) => [x * 11, y * 15, (x * y) % 256]);

test('reads back the pixels under every row filter', () => {
  for (const filter of [0, 1, 2, 3, 4])
    expect(decodePng(encodePng(gradient, () => filter))).toEqual(gradient);

  expect(decodePng(encodePng(gradient))).toEqual(gradient);
});

test("reads Bun.Image's own PNGs, which carry alpha and split their data", async () => {
  const png = await new Bun.Image(encodePng(gradient)).png({ compressionLevel: 0 }).bytes();

  expect(decodePng(png)).toEqual(gradient);
});

test('refuses what is not a PNG it can read', () => {
  const png = encodePng(gradient);

  expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow('Not a PNG.');
  expect(() => decodePng(png.subarray(0, 60))).toThrow('cut short');

  // A 16-bit depth.
  const deep = png.slice();

  deep[24] = 16;
  expect(() => decodePng(deep)).toThrow('not 8-bit');

  // An unknown row filter.
  const raw = new Uint8Array(1 + 3);

  raw[0] = 9;

  const odd = encodePng(paint(1, 1, () => [1, 2, 3]));
  const idat = deflateSync(raw);

  expect(() =>
    decodePng(
      new Uint8Array(Buffer.concat([odd.subarray(0, 33), withIdat(idat), odd.subarray(-12)])),
    ),
  ).toThrow('unknown row filter');
});

// An IDAT chunk around `data`; the decoder doesn't check checksums.
function withIdat(data: Uint8Array) {
  const out = new Uint8Array(12 + data.length);

  new DataView(out.buffer).setUint32(0, data.length);
  out.set([73, 68, 65, 84], 4);
  out.set(data, 8);

  return out;
}
