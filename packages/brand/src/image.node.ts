import { deflateSync } from 'node:zlib';

import { channels, ONE_DARK } from '@visor/shared/appearance/themes';

import { LAUNCH_BACKGROUND } from './palette';
import {
  markStart,
  SENTINEL_SIZE,
  SENTINEL_TILE,
  sentinelCentre,
  sentinelGrid,
  sentinelSample,
} from './sentinel';

// Raster images of Sentinel for places with no theme: launch images, app, web app and extension
// icons, and the Home Assistant integration's. Each draws the eye in One Dark's accent on its panel.

/** A tile behind the mark, `inset` pixels in from each edge with corners of `radius`. */
type Tile = { inset: number; radius: number };

type PngOptions = {
  width: number;
  height: number;
  /** The mark's width in pixels, centred and cropped to the image; without one, just the panel. */
  mark?: number;
  /** A rounded tile, clear outside it; without one, the whole image is the panel colour. */
  tile?: Tile;
  /** The panel's colour; One Dark's panel unless it says. */
  background?: string;
};

const chunk = (type: string, data: Uint8Array) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const frame = Buffer.alloc(body.length + 8);

  frame.writeUInt32BE(data.length, 0);
  body.copy(frame, 4);
  frame.writeUInt32BE(Bun.hash.crc32(body), body.length + 4);

  return frame;
};

// How much of a pixel the rounded tile covers, from a 4 by 4 grid of samples in it.
const tileCoverage = (x: number, y: number, size: number, { inset, radius }: Tile) => {
  let inside = 0;

  for (let sy = 0; sy < 4; sy++)
    for (let sx = 0; sx < 4; sx++) {
      const px = x + (sx + 0.5) / 4;
      const py = y + (sy + 0.5) / 4;
      const dx = Math.max(inset + radius - px, px - (size - inset - radius), 0);
      const dy = Math.max(inset + radius - py, py - (size - inset - radius), 0);

      if (dx * dx + dy * dy <= radius * radius && px >= inset && py >= inset) inside++;
    }

  return inside / 16;
};

/**
 * Sentinel as an RGBA PNG: the mark `mark` pixels wide with its sphere in the image's middle. At a
 * multiple of 64 on an even size that lands on whole pixels, so each mark pixel stays square and
 * sharp, the way the loader draws it.
 */
export const sentinelPng = ({
  width,
  height,
  mark = 0,
  tile,
  background: panelColor = LAUNCH_BACKGROUND,
}: PngOptions) => {
  const grid = sentinelGrid();
  const background = channels(panelColor);
  const [centreX, centreY] = sentinelCentre();
  const left = markStart(width, centreX, mark);
  const top = markStart(height, centreY, mark);
  const scale = SENTINEL_SIZE / mark;
  const stride = width * 4 + 1;
  const rows = Buffer.alloc(stride * height);

  const pixel = (x: number, y: number, behind: number) => {
    const inMark = x + 1 > left && x < left + mark && y + 1 > top && y < top + mark;

    const { alpha, color } = inMark
      ? sentinelSample(grid, ONE_DARK.accent, [
          (x - left) * scale,
          (y - top) * scale,
          (x + 1 - left) * scale,
          (y + 1 - top) * scale,
        ])
      : { alpha: 0, color: [0, 0, 0] };

    const opacity = alpha + behind * (1 - alpha);
    const at = y * stride + 1 + x * 4;

    for (let channel = 0; channel < 3; channel++)
      rows[at + channel] = opacity
        ? Math.round(
            ((color[channel] ?? 0) * alpha + (background[channel] ?? 0) * behind * (1 - alpha)) /
              opacity,
          )
        : 0;

    rows[at + 3] = Math.round(opacity * 255);
  };

  if (tile) {
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) pixel(x, y, tileCoverage(x, y, width, tile));
  } else {
    // A launch image is mostly panel: fill it a row at a time, then draw the mark's square.
    const panel = Buffer.alloc(stride);

    for (let x = 0; x < width; x++) panel.set([...background, 255], 1 + x * 4);

    for (let y = 0; y < height; y++) panel.copy(rows, y * stride);

    for (let y = Math.max(0, Math.floor(top)); y < Math.min(height, top + mark); y++)
      for (let x = Math.max(0, Math.floor(left)); x < Math.min(width, left + mark); x++)
        pixel(x, y, 1);
  }

  const header = Buffer.alloc(13);

  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);

  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', header),
      chunk('IDAT', deflateSync(rows)),
      chunk('IEND', new Uint8Array()),
    ]),
  );
};

/**
 * An app icon in the macOS shape: a rounded tile inset from the canvas, as Apple's grid has it, with
 * the sphere filling about as much of it as the iPhone's home screen icon.
 */
export const appIconPng = (size: number) =>
  sentinelPng({
    width: size,
    height: size,
    mark: Math.round((size * 896) / 1024),
    tile: { inset: (size * 100) / 1024, radius: (size * 185) / 1024 },
  });

/** The mark's width on the iPhone home screen icon, inside the maskable safe zone. */
export const TOUCH_ICON_MARK = 192;

/**
 * The iPhone home screen icon: a full-bleed square iOS rounds itself, a shade lighter than a dark
 * wallpaper so its edge shows as other icons' do. The web app and the phone setup profile's home
 * screen shortcut both use it.
 */
export const touchIconPng = () =>
  sentinelPng({ width: 180, height: 180, mark: TOUCH_ICON_MARK, background: ONE_DARK.border });

/** The favicon's tile as a PNG, for the browser extension's and Home Assistant's icons. */
export const sentinelIconPng = (size: number) =>
  sentinelPng({
    width: size,
    height: size,
    mark: Math.round((size * SENTINEL_TILE.mark) / SENTINEL_SIZE),
    tile: { inset: 0, radius: (size * SENTINEL_TILE.radius) / SENTINEL_SIZE },
  });

/** Every image a macOS iconset holds, by file name: each size at one and two pixels to a point. */
export const macIconset = () =>
  [16, 32, 128, 256, 512].flatMap((size) =>
    [1, 2].map((scale) => ({
      name: `icon_${size}x${size}${scale === 2 ? '@2x' : ''}.png`,
      png: appIconPng(size * scale),
    })),
  );
