import { join } from 'node:path';

import { clamp, gridAt } from '../src/dither/grid';
import { rgbaPng } from '../src/image.node';
import { INTRO_FILES, PORTRAIT_DOTS } from '../src/templates/thumbnails';

const ROOT = join(import.meta.dir, '../../..');
const OUTLINE = 2;
const RIM = 5;

const photoPath = process.argv[2];

if (!photoPath) throw new Error('Usage: bun run brand:portrait <square cutout photo>');

const INK = { shell: [255, 0, 0, 255], accent: [0, 255, 0, 255], shade: [0, 0, 255, 255] };

const pixels = async (format: 'rgba' | 'gray', filters: string[]) => {
  const size = `${PORTRAIT_DOTS}x${PORTRAIT_DOTS}!`;
  const box = ['-filter', 'Box', '-resize', size, '-depth', '8', `${format}:-`];

  return new Uint8Array(await Bun.$`magick ${photoPath} ${filters} ${box}`.quiet().arrayBuffer());
};

const photo = await pixels('rgba', []);

const tones = await pixels(
  'gray',
  '-background black -alpha remove -alpha off -colorspace Gray -clahe 20x20%+128+2.4 -unsharp 0x3+1.1+0'.split(
    ' ',
  ),
);

const outside = (x: number, y: number) =>
  x < 0 ||
  x >= PORTRAIT_DOTS ||
  (y >= 0 && y < PORTRAIT_DOTS && (photo[(y * PORTRAIT_DOTS + x) * 4 + 3] ?? 0) < 128);

const fromEdge = (x: number, y: number) => {
  for (let step = 1; step <= RIM; step++) {
    for (const [dx, dy] of [
      [step, 0],
      [-step, 0],
      [0, step],
      [0, -step],
      [step, -step],
      [-step, -step],
    ] as const) {
      if (outside(x + dx, y + dy)) return step;
    }
  }

  return Infinity;
};

const inkAt = (x: number, y: number) => {
  const edge = fromEdge(x, y);

  if (edge <= OUTLINE) return INK.accent;

  const at = y * PORTRAIT_DOTS + x;
  const [red = 0, green = 0, blue = 0] = photo.subarray(at * 4, at * 4 + 3);
  const bright = 0.3 * red + 0.59 * green + 0.11 * blue > 76;
  const skin = bright || (red > 70 && red > blue * 1.12);
  const light = clamp(((tones[at] ?? 0) / 255 - 0.2) / 0.72) ** 1.25;

  if (skin) return light > gridAt(x, y) ? INK.shell : INK.shade;

  const rim = clamp(1 - (edge - 1) / RIM) * 0.8;

  return Math.max(rim, light * 0.62) > gridAt(x, y) ? INK.accent : INK.shade;
};

const stride = PORTRAIT_DOTS * 4 + 1;
const rows = Buffer.alloc(stride * PORTRAIT_DOTS);

for (let y = 0; y < PORTRAIT_DOTS; y++) {
  for (let x = 0; x < PORTRAIT_DOTS; x++) {
    if (!outside(x, y)) rows.set(inkAt(x, y), y * stride + 1 + x * 4);
  }
}

await Bun.write(
  join(ROOT, INTRO_FILES['portrait.png']),
  rgbaPng(PORTRAIT_DOTS, PORTRAIT_DOTS, rows),
);
