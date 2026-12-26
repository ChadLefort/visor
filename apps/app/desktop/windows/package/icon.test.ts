import { expect, test } from 'bun:test';

import { appIconPng } from '@visor/brand/image.node';

import { appIco } from './icon';

test('holds the app icon at each size Windows asks for, where its directory says', () => {
  const icon = appIco();
  const count = icon.readUInt16LE(4);

  expect([icon.readUInt16LE(0), icon.readUInt16LE(2)]).toEqual([0, 1]);

  const images = Array.from({ length: count }, (_, index) => {
    const entry = icon.subarray(6 + index * 16);
    const offset = entry.readUInt32LE(12);

    return {
      width: entry.readUInt8(0) || 256,
      height: entry.readUInt8(1) || 256,
      png: icon.subarray(offset, offset + entry.readUInt32LE(8)),
    };
  });

  expect(images.map(({ width, height }) => [width, height])).toEqual([
    [16, 16],
    [32, 32],
    [48, 48],
    [256, 256],
  ]);

  for (const { width, png } of images) expect(png).toEqual(Buffer.from(appIconPng(width)));

  expect(images.at(-1)?.png.at(-1)).toBe(icon.at(-1));
});
