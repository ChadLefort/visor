import { expect, test } from 'bun:test';

import { pngChunk } from '@visor/brand/image.node';

import { readPixels } from './png';
import { encodePng, paint, pngFile } from './png.fixture';

test('reads a palette with transparency, and faint and clear pixels as they are', async () => {
  const palette = pngChunk('PLTE', new Uint8Array([1, 2, 3, 4, 5, 6]));
  const alphas = pngChunk('tRNS', new Uint8Array([0]));
  const indexed = pngFile(2, 1, 3, new Uint8Array([0, 0, 1]), [palette, alphas]);

  expect(await readPixels(new Bun.Image(indexed))).toEqual({
    width: 2,
    height: 1,
    pixels: new Uint8Array([1, 2, 3, 0, 4, 5, 6, 255]),
  });

  const drawn = paint(300, 200, (x, y) => [x % 256, y, 9, (x * y) % 256]);

  expect(await readPixels(new Bun.Image(encodePng(drawn)))).toEqual(drawn);
});

test('refuses a picture that is cut short or claims more pixels than allowed', async () => {
  const picture = encodePng(paint(64, 64, () => [1, 2, 3]));

  await expect(readPixels(new Bun.Image(picture.subarray(0, 60)))).rejects.toThrow();
  await expect(readPixels(new Bun.Image(picture, { maxPixels: 64 }))).rejects.toThrow();
});
