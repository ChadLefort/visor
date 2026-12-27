import { expect, test } from 'bun:test';

import { appIco, trayIco } from './ico';

const picturesIn = (icon: Buffer) =>
  Array.from({ length: icon.readUInt16LE(4) }, (_, index) => {
    const entry = icon.subarray(6 + index * 16);
    const offset = entry.readUInt32LE(12);
    const png = icon.subarray(offset, offset + entry.readUInt32LE(8));

    return {
      listed: entry.readUInt8(0) || 256,
      drawn: [png.readUInt32BE(16), png.readUInt32BE(20)],
      ends: png.subarray(-8, -4).toString('ascii'),
    };
  });

test('holds a whole picture at every size Windows asks for, where its directory says', () => {
  const pictures = picturesIn(appIco('#4ec9b0'));

  for (const { listed, drawn, ends } of pictures) {
    expect(drawn).toEqual([listed, listed]);
    expect(ends).toBe('IEND');
  }

  const sizes = pictures.map(({ listed }) => listed);

  for (const scale of [1, 1.25, 1.5, 1.75, 2]) {
    for (const size of [16, 24]) expect(sizes).toContain(size * scale);
  }

  expect(sizes).toContain(256);
});

test('holds the tray icon at twice the size the tray shows', () => {
  expect(picturesIn(trayIco('#4ec9b0')).map(({ listed }) => listed / 2)).toEqual([
    16, 20, 24, 28, 32,
  ]);
});
