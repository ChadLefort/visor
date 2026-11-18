import { expect, it } from 'bun:test';
import { inflateSync } from 'node:zlib';

import { channels } from '@visor/shared/appearance/themes';

import { appIconPng, sentinelIconPng, sentinelPng } from './image.node';
import { LAUNCH_BACKGROUND } from './palette';

const PANEL = channels(LAUNCH_BACKGROUND);

// The sphere's gaps to the tile's edges: the tile is every pixel at least half opaque, the sphere
// those of them clearly off the panel colour. sentinelPng writes no row filters.
const margins = (png: Uint8Array) => {
  const bytes = Buffer.from(png);
  const width = bytes.readUInt32BE(16);
  const rows = inflateSync(bytes.subarray(bytes.indexOf('IDAT') + 4, bytes.indexOf('IEND') - 8));
  const tile = { left: width, top: width, right: -1, bottom: -1 };
  const mark = { ...tile };

  const grow = (box: typeof tile, x: number, y: number) => {
    box.left = Math.min(box.left, x);
    box.top = Math.min(box.top, y);
    box.right = Math.max(box.right, x);
    box.bottom = Math.max(box.bottom, y);
  };

  for (let y = 0; y < width; y++)
    for (let x = 0; x < width; x++) {
      const at = y * (width * 4 + 1) + 1 + x * 4;

      if ((rows[at + 3] ?? 0) < 128) continue;

      grow(tile, x, y);

      if (PANEL.some((value, channel) => Math.abs((rows[at + channel] ?? 0) - value) > 10))
        grow(mark, x, y);
    }

  return {
    left: mark.left - tile.left,
    right: tile.right - mark.right,
    top: mark.top - tile.top,
    bottom: tile.bottom - mark.bottom,
  };
};

it("centres the sphere in every icon's tile to within a pixel", () => {
  const icons = [
    sentinelPng({ width: 180, height: 180, mark: 192 }),
    sentinelPng({ width: 192, height: 192, mark: 128 }),
    sentinelPng({ width: 512, height: 512, mark: 448 }),
    ...[32, 64, 128, 256, 512, 1024].map(appIconPng),
    ...[32, 48, 72, 96, 144, 192, 256, 512].map(sentinelIconPng),
  ];

  for (const icon of icons) {
    const { left, right, top, bottom } = margins(icon);

    expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
    expect(Math.abs(top - bottom)).toBeLessThanOrEqual(1);
  }

  // The iPhone's home screen icon, exactly.
  expect(margins(sentinelPng({ width: 180, height: 180, mark: 192 }))).toEqual({
    left: 15,
    right: 15,
    top: 15,
    bottom: 15,
  });
});
