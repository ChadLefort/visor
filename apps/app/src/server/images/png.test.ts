import { expect, test } from 'bun:test';
import { deflateSync } from 'node:zlib';

import { decodePng } from './png';

const chunk = (type: string, data: Uint8Array) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const out = Buffer.alloc(body.length + 8);

  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);

  return out;
};

// A PNG of `rows`, each a filter byte and then the row's bytes, of the given color type.
const png = (
  width: number,
  height: number,
  type: number,
  rows: number[][],
  extra: Buffer[] = [],
) => {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, type, 0, 0, 0], 8);

  return new Uint8Array(
    Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      chunk('IHDR', header),
      ...extra,
      chunk('IDAT', deflateSync(Buffer.from(rows.flat()))),
      chunk('IEND', new Uint8Array()),
    ]),
  );
};

test('decodes RGBA rows under every filter', () => {
  // Two pixels a row: red then green, written with each of the five filters in turn.
  const plain = [255, 0, 0, 255, 0, 255, 0, 255];

  const rows = [
    [0, ...plain],
    // Sub: each byte less the one four before it.
    [1, 255, 0, 0, 255, 1, 255, 0, 0],
    // Up: each byte less the one above, which is the same.
    [2, 0, 0, 0, 0, 0, 0, 0, 0],
    // Average: each byte less the mean of the one four before and the one above.
    [3, 128, 0, 0, 128, 129, 128, 0, 0],
    // Paeth over an identical row above predicts every byte exactly.
    [4, 0, 0, 0, 0, 0, 0, 0, 0],
  ];

  const image = decodePng(png(2, 5, 6, rows));

  expect([image.width, image.height]).toEqual([2, 5]);

  for (let y = 0; y < 5; y++) expect([...image.pixels.subarray(y * 8, y * 8 + 8)]).toEqual(plain);
});

test('decodes RGB, grayscale with and without alpha, and a palette with transparency', () => {
  expect([...decodePng(png(1, 1, 2, [[0, 10, 20, 30]])).pixels]).toEqual([10, 20, 30, 255]);
  expect([...decodePng(png(1, 1, 0, [[0, 40]])).pixels]).toEqual([40, 40, 40, 255]);
  expect([...decodePng(png(1, 1, 4, [[0, 40, 7]])).pixels]).toEqual([40, 40, 40, 7]);

  const palette = chunk('PLTE', new Uint8Array([1, 2, 3, 4, 5, 6]));
  const alphas = chunk('tRNS', new Uint8Array([0]));

  expect([...decodePng(png(2, 1, 3, [[0, 0, 1]], [palette, alphas])).pixels]).toEqual([
    1, 2, 3, 0, 4, 5, 6, 255,
  ]);
});

test("reads Bun.Image's own PNGs, which split their data", async () => {
  const width = 23;
  const height = 17;

  const rows = Array.from({ length: height }, (_, y) => [
    0,
    ...Array.from({ length: width }, (__, x) => [x * 11, y * 15, (x * y) % 256, 255]).flat(),
  ]);

  const drawn = decodePng(png(width, height, 6, rows));

  const again = await new Bun.Image(png(width, height, 6, rows))
    .png({ compressionLevel: 0 })
    .bytes();

  expect(decodePng(again)).toEqual(drawn);
});

test("refuses what isn't a PNG it can read", () => {
  const image = png(1, 1, 2, [[0, 1, 2, 3]]);

  expect(() => decodePng(new Uint8Array([1, 2, 3]))).toThrow("isn't a PNG");
  expect(() => decodePng(image.subarray(0, 30))).toThrow('cut short');

  // A 16-bit depth.
  const deep = image.slice();

  deep[24] = 16;
  expect(() => decodePng(deep)).toThrow('Only 8-bit');

  expect(() => decodePng(png(1, 1, 2, [[9, 1, 2, 3]]))).toThrow("isn't one PNG has");
  // Rows short of what the header says.
  expect(() => decodePng(png(2, 1, 2, [[0, 1, 2, 3]]))).toThrow('cut short');
});

test('refuses a PNG too big to draw before allocating it', () => {
  expect(() => decodePng(png(4097, 1, 6, [[0, 0, 0, 0, 0]]))).toThrow('1 to 4096 pixels a side');
  expect(() => decodePng(png(0, 1, 6, [[0]]))).toThrow('1 to 4096 pixels a side');

  // A header that undersells its rows can't inflate past what it said.
  const bomb = png(1, 1, 6, [Array.from({ length: 1_000_000 }, () => 0)]);

  expect(() => decodePng(bomb)).toThrow();
});
