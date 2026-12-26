import { NativeImage, resolveImageRenderProtocol } from '@opentui/core';
import type { TerminalCapabilities } from '@opentui/core';
import { BLINK, lidAt } from '@visor/brand/dither/eye';
import type { Gaze } from '@visor/brand/dither/eye';
import { eyePixels, pixelOf } from '@visor/brand/dither/eye-pixels';
import { haloAt } from '@visor/brand/dither/glow';
import { STILL_EYE_CELLS } from '@visor/brand/dither/still-eye';
import type { CliColors } from '@visor/cli-shared/theme/colors';
import { channels, mixHex } from '@visor/shared/appearance/themes';

import { eyeInks } from './eye-inks';

const MARGIN = 12;
const CELLS = STILL_EYE_CELLS + MARGIN * 2;
const SCALE = 4;

const SIDE = CELLS * SCALE;

const MIDDLE = (CELLS - 1) / 2;
const RADIUS = STILL_EYE_CELLS / 2;
const HALO = { x: MIDDLE, y: MIDDLE, radius: RADIUS, span: RADIUS * 3 };

export const showsImages = (capabilities: TerminalCapabilities | null, hasResolution: boolean) =>
  resolveImageRenderProtocol('auto', capabilities, hasResolution) !== 'blocks';

const artist = (hex: CliColors) => {
  const inks = eyeInks(hex);
  const eye = new Uint32Array(STILL_EYE_CELLS ** 2);
  const look = eyePixels(eye, STILL_EYE_CELLS, inks);

  // oxlint-disable-next-line visor/comments -- a terminal shows its own background through an image's clear pixels
  // A theme's page isn't the terminal's color, so the page is part of the image.
  const page = Uint32Array.from({ length: CELLS ** 2 }, (_, at) => {
    const glow = haloAt(at % CELLS, Math.floor(at / CELLS), HALO)?.strength ?? 0;

    return pixelOf(channels(mixHex(hex.panel, hex.primary, glow)));
  });

  const cellAt = (x: number, y: number) => {
    const [across, down] = [x - MARGIN, y - MARGIN];
    const inside = Math.min(across, down) >= 0 && Math.max(across, down) < STILL_EYE_CELLS;

    return (inside && eye[down * STILL_EYE_CELLS + across]) || (page[y * CELLS + x] ?? 0);
  };

  return (gaze: Gaze, t: number) => {
    look(gaze, t);

    const pixels = Uint32Array.from({ length: SIDE ** 2 }, (_, at) =>
      cellAt(Math.floor((at % SIDE) / SCALE), Math.floor(at / SIDE / SCALE)),
    );

    return NativeImage.fromRgba(new Uint8Array(pixels.buffer), SIDE, SIDE);
  };
};

type Drawn = { hex: CliColors; draw: ReturnType<typeof artist>; frames: Map<string, NativeImage> };

let drawn: Drawn | undefined;

const drawnIn = (hex: CliColors) => {
  if (drawn?.hex === hex) return drawn;

  for (const image of drawn?.frames.values() ?? []) image.dispose();

  drawn = { hex, draw: artist(hex), frames: new Map() };

  return drawn;
};

export const eyeImage = (hex: CliColors, gaze: Gaze, t: number) => {
  const { draw, frames } = drawnIn(hex);
  const blinking = lidAt(t) > 0.5;
  const key = `${gaze.x} ${gaze.y} ${blinking}`;
  const image = frames.get(key) ?? draw(gaze, blinking ? BLINK / 2 : 0);

  frames.set(key, image);

  return image;
};
