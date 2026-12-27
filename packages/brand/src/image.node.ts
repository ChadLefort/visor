import { deflateSync } from 'node:zlib';

import { channels, ONE_DARK } from '@visor/shared/appearance/themes';

import { ICON_DOTS, iconDots, iconInks, isAccent } from './icon/icon-dots';
import type { IconColors, IconInk } from './icon/icon-dots';
import { averageColor, inkColors, MASCOT_TILE, mascotGrid } from './mascot';
import { MASCOT_SIZE } from './mascot-mark';
import { LAUNCH_BACKGROUND } from './palette';

type Tile = { inset: number; radius: number };

export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export const pngChunk = (type: string, data: Uint8Array) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const frame = Buffer.alloc(body.length + 8);

  frame.writeUInt32BE(data.length, 0);
  body.copy(frame, 4);
  frame.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);

  return frame;
};

export const rgbaPng = (width: number, height: number, rows: Uint8Array) => {
  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);

  return new Uint8Array(
    Buffer.concat([
      PNG_SIGNATURE,
      pngChunk('IHDR', header),
      pngChunk('IDAT', deflateSync(rows)),
      pngChunk('IEND', new Uint8Array()),
    ]),
  );
};

const tileCoverage = (x: number, y: number, size: number, { inset, radius }: Tile) => {
  let inside = 0;

  for (let sy = 0; sy < 4; sy++) {
    for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4;
      const py = y + (sy + 0.5) / 4;
      const dx = Math.max(inset + radius - px, px - (size - inset - radius), 0);
      const dy = Math.max(inset + radius - py, py - (size - inset - radius), 0);

      if (dx * dx + dy * dy <= radius * radius && px >= inset && py >= inset) inside++;
    }
  }

  return inside / 16;
};

export const mascotPng = ({
  width,
  height,
  mark = 0,
  background = LAUNCH_BACKGROUND,
}: {
  width: number;
  height: number;
  mark?: number;
  background?: string;
}) => {
  const ground = channels(background);
  const dots = inkColors(mascotGrid(), ONE_DARK.accent);
  const left = (width - mark) / 2;
  const top = (height - mark) / 2;
  const scale = MASCOT_SIZE / mark;
  const stride = width * 4 + 1;
  const rows = Buffer.alloc(stride * height);
  const panel = Buffer.alloc(stride);

  for (let x = 0; x < width; x++) panel.set([...ground, 255], 1 + x * 4);

  for (let y = 0; y < height; y++) panel.copy(rows, y * stride);

  for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, top + mark); y++) {
    for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, left + mark); x++) {
      const { alpha, color } = averageColor(dots, [
        (x - left) * scale,
        (y - top) * scale,
        (x + 1 - left) * scale,
        (y + 1 - top) * scale,
      ]);

      rows.set(
        color.map((channel, at) => Math.round(channel * alpha + (ground[at] ?? 0) * (1 - alpha))),
        y * stride + 1 + x * 4,
      );
    }
  }

  return rgbaPng(width, height, rows);
};

const ONE_DARK_ICON: IconColors = { accent: ONE_DARK.accent, background: ONE_DARK.bg };

export const iconPng = (
  size: number,
  {
    tile = { inset: 0, radius: 0 },
    colors = ONE_DARK_ICON,
  }: { tile?: Tile; colors?: IconColors } = {},
) => {
  const dots = iconDots(colors);
  const scale = ICON_DOTS / (size - 2 * tile.inset);
  const stride = size * 4 + 1;
  const rows = Buffer.alloc(stride * size);
  const at = (pixel: number) => Math.min(ICON_DOTS, Math.max(0, (pixel - tile.inset) * scale));

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const shown = tileCoverage(x, y, size, tile);

      if (!shown) continue;

      const { color } = averageColor(dots, [at(x), at(y), at(x + 1), at(y + 1)]);

      rows.set([...color, Math.round(shown * 255)], y * stride + 1 + x * 4);
    }
  }

  return rgbaPng(size, size, rows);
};

const appTile = (size: number): Tile => ({
  inset: (size * 100) / 1024,
  radius: (size * 185) / 1024,
});

export const appIconPng = (size: number) => iconPng(size, { tile: appTile(size) });

const LAYER_DOT = 8;
const LAYER_INSET = 70;
const LAYER_SIZE = ICON_DOTS * LAYER_DOT + 2 * LAYER_INSET;

type Pixel = readonly [red: number, green: number, blue: number, alpha: number];

const CLEAR: Pixel = [0, 0, 0, 0];

const layerPng = (pixel: (x: number, y: number) => Pixel) => {
  const stride = LAYER_SIZE * 4 + 1;
  const rows = Buffer.alloc(stride * LAYER_SIZE);

  for (let y = 0; y < LAYER_SIZE; y++) {
    for (let x = 0; x < LAYER_SIZE; x++) rows.set(pixel(x, y), y * stride + 1 + x * 4);
  }

  return rgbaPng(LAYER_SIZE, LAYER_SIZE, rows);
};

export const appIconLayers = () => {
  const tile = { ...appTile(LAYER_SIZE), inset: LAYER_INSET };
  const inks = iconInks();

  const inkLayer = (shown: (dot: IconInk) => boolean) =>
    layerPng((x, y) => {
      const at = (pixel: number) => Math.floor((pixel - tile.inset) / LAYER_DOT);
      const dot = inks[at(y)]?.[at(x)];

      if (!dot || !shown(dot)) return CLEAR;

      const [red, green, blue] = isAccent(dot) ? [0, 0, 0] : channels(dot.ink);
      const alpha = dot.strength * tileCoverage(x, y, LAYER_SIZE, tile);

      return [red, green, blue, Math.round(alpha * 255)];
    });

  return {
    tile: layerPng((x, y) => [0, 0, 0, Math.round(tileCoverage(x, y, LAYER_SIZE, tile) * 255)]),
    accent: inkLayer(isAccent),
    ink: inkLayer((dot) => !isAccent(dot)),
  };
};

export const mascotIconPng = (size: number) =>
  iconPng(size, { tile: { inset: 0, radius: (size * MASCOT_TILE.radius) / MASCOT_SIZE } });

export const macIconset = () =>
  [16, 32, 128, 256, 512].flatMap((size) =>
    [1, 2].map((scale) => ({
      name: `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`,
      png: appIconPng(size * scale),
    })),
  );
