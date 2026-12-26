import { NativeImage } from '@opentui/core';
import type { Gaze } from '@visor/brand/dither/eye';
import { pixelOf } from '@visor/brand/dither/eye-pixels';
import { MASCOT_REACH } from '@visor/brand/intro';
import { inkColors, MASCOT_GLOW, mascotGrid } from '@visor/brand/mascot';
import { MASCOT_SIZE, MASCOT_SPHERE } from '@visor/brand/mascot-mark';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { channels, luminance, mixHex } from '@visor/shared/appearance/themes';

import { imageFrames } from './image-frames';

const SCALE = 4;
const SIDE = MASCOT_SIZE * SCALE;

const SHADES = 255;

const shine = (beyond: number, { reach }: { reach: number }, percent: number) =>
  Math.max(0, 1 - beyond / (MASCOT_SIZE * reach)) ** 2 * (percent / 100);

const glowAt = (at: number, tone: 'dark' | 'light') => {
  const fromMiddle = (pixel: number) => (pixel + 0.5) / SCALE - MASCOT_SIZE / 2;
  const across = fromMiddle(at % SIDE);
  const down = fromMiddle(Math.floor(at / SIDE));
  const beyond = Math.max(0, Math.hypot(across, down) - MASCOT_SPHERE / 2);
  const { wide, tight } = MASCOT_GLOW;
  const far = shine(beyond, wide, wide[tone]);

  return far + shine(beyond, tight, tight[tone]) * (1 - far);
};

const artist = (hex: CliColors) => {
  const tone = luminance(hex.text) > luminance(hex.panel) ? 'dark' : 'light';

  const shades = Array.from({ length: SHADES + 1 }, (_, shade) =>
    pixelOf(channels(mixHex(hex.panel, hex.primary, shade / SHADES))),
  );

  // oxlint-disable-next-line visor/comments -- a terminal shows its own background through an image's clear pixels
  // A theme's page isn't the terminal's color, so the page is part of the image.
  const page = Uint32Array.from(
    { length: SIDE ** 2 },
    (_, at) => shades[Math.round(glowAt(at, tone) * SHADES)] ?? 0,
  );

  return (x: number, y: number) => {
    const cells = inkColors(mascotGrid(x, y), hex.primary).map((row) =>
      row.map((color) => {
        if (!color) return undefined;

        const [red = 0, green = 0, blue = 0] = color;

        return pixelOf([red, green, blue]);
      }),
    );

    const pixels = page.map(
      (under, at) =>
        cells[Math.floor(at / SIDE / SCALE)]?.[Math.floor((at % SIDE) / SCALE)] ?? under,
    );

    return NativeImage.fromRgba(new Uint8Array(pixels.buffer), SIDE, SIDE);
  };
};

const frames = imageFrames(artist);

const cellsOff = (gaze: number) => Math.round(gaze * MASCOT_REACH) + 0;

export const markImage = (hex: CliColors, gaze: Gaze) => {
  const [x, y] = [cellsOff(gaze.x), cellsOff(gaze.y)];

  return frames(hex, `${x} ${y}`, (draw) => draw(x, y));
};
