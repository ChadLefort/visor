import { decodePng, type Pixels } from './png';

/** The long side a photo is shrunk to before its subject is looked for. */
const SIDE = 64;
const MAX_PIXELS = 64_000_000;

/** How wide the border is that shows the background, as a share of the short side. */
const BORDER = 0.06;

/** A color is the background's when at least this share of the border has it. */
const COMMON = 0.05;

/** How far past either of two background colors a blend of them may ring when shrunk. */
const OVERSHOOT = 0.25;

/** How much of the border may be sharper or more saturated than the background is. */
const USUAL = 0.9;

/**
 * What counts as fully standing out for each cue, so faint differences stay faint: a color this
 * far from the background's (of 441 between black and white), a change in lightness this sharp
 * from one pixel to the next but one, and saturation this much above the border's.
 */
const FULL = { difference: 120, sharp: 0.25, vivid: 0.4 };

/**
 * At most this spread counts as one subject. Spread is the weight's standard deviation along the
 * wider of the two sides, against that of weight spread evenly over the whole picture.
 */
export const SUBJECT_SPREAD = 0.75;

// A uniform spread over 0 to 1 has this standard deviation.
const EVEN = Math.sqrt(1 / 12);

type Color = [red: number, green: number, blue: number];

const round = (value: number) => Math.round(value * 1000) / 1000;

// The value `share` of the way up the sorted values.
const rank = (values: number[], share: number) =>
  values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) * share)] ?? 0;

const median = (values: number[]) => rank(values, 0.5);

const scaled = (values: Float32Array, full: number) =>
  values.map((value) => Math.min(value / full, 1));

const colorAt = ({ rgb }: Pixels, at: number): Color => [
  rgb[at * 3],
  rgb[at * 3 + 1],
  rgb[at * 3 + 2],
];

// The pixels of the picture's border, a ring `BORDER` of its short side wide.
const ringOf = ({ width, height }: Pixels) => {
  const ring = Math.max(1, Math.round(Math.min(width, height) * BORDER));

  const inside = (x: number, y: number) =>
    x >= ring && x < width - ring && y >= ring && y < height - ring;

  return Array.from({ length: width * height }, (_, at) => at).filter(
    (at) => !inside(at % width, Math.floor(at / width)),
  );
};

/**
 * The background's colors: the average of each coarse color that at least `COMMON` of the
 * border has, so both stripes of a striped sofa count, and a tail reaching the edge doesn't. The
 * border's median when no color is that common.
 */
const backgroundColors = (pixels: Pixels, ring: number[]): Color[] => {
  const bins = new Map<number, { count: number; sum: Color }>();

  for (const at of ring) {
    const color = colorAt(pixels, at);
    const key = ((color[0] >> 5) << 6) | ((color[1] >> 5) << 3) | (color[2] >> 5);
    const bin = bins.get(key) ?? { count: 0, sum: [0, 0, 0] };

    bin.count++;
    bin.sum = [bin.sum[0] + color[0], bin.sum[1] + color[1], bin.sum[2] + color[2]];
    bins.set(key, bin);
  }

  const common = [...bins.values()]
    .filter(({ count }) => count >= ring.length * COMMON)
    .map(({ count, sum }) => sum.map((channel) => channel / count) as Color);

  if (common.length) return common;

  const channel = (index: number) => median(ring.map((at) => pixels.rgb[at * 3 + index]));

  return [[channel(0), channel(1), channel(2)]];
};

// How far a color is from the background's colors, or from any blend of two of them, as a shrunk
// picture shows where two meet. A blend may overshoot either color a little, as resizing rings.
const distance = (color: Color, background: Color[]) => {
  let least = Infinity;

  for (const [index, from] of background.entries())
    for (const to of background.slice(index)) {
      const span = to.map((channel, at) => channel - from[at]);
      const length = span.reduce((sum, value) => sum + value * value, 0);

      const along = length
        ? span.reduce((sum, value, at) => sum + value * (color[at] - from[at]), 0) / length
        : 0;

      const share = Math.min(Math.max(along, -OVERSHOOT), 1 + OVERSHOOT);

      least = Math.min(
        least,
        Math.hypot(...color.map((channel, at) => channel - from[at] - share * span[at])),
      );
    }

  return least;
};

// Each pixel's lightness, saturation and how sharply its lightness changes, from 0 to 1.
const tones = (pixels: Pixels) => {
  const { width, height } = pixels;
  const count = width * height;
  const lightness = new Float32Array(count);
  const saturation = new Float32Array(count);
  const edges = new Float32Array(count);

  for (let at = 0; at < count; at++) {
    const [red, green, blue] = colorAt(pixels, at);
    const most = Math.max(red, green, blue);

    lightness[at] = (0.299 * red + 0.587 * green + 0.114 * blue) / 255;
    saturation[at] = most ? (most - Math.min(red, green, blue)) / most : 0;
  }

  const light = (x: number, y: number) =>
    lightness[Math.min(Math.max(y, 0), height - 1) * width + Math.min(Math.max(x, 0), width - 1)];

  for (let at = 0; at < count; at++) {
    const x = at % width;
    const y = Math.floor(at / width);

    edges[at] = Math.hypot(light(x + 1, y) - light(x - 1, y), light(x, y + 1) - light(x, y - 1));
  }

  return { saturation, edges };
};

// Each value as the least around it, three by three, so thin lines go and only areas stay: the
// blend a shrunk horizon leaves between sky and ground is no subject.
const eroded = (values: Float32Array, width: number) => {
  const height = values.length / width;

  return values.map((_, at) => {
    const x = at % width;
    const y = Math.floor(at / width);
    let least = Infinity;

    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = Math.min(Math.max(x + dx, 0), width - 1);
        const ny = Math.min(Math.max(y + dy, 0), height - 1);

        least = Math.min(least, values[ny * width + nx]);
      }

    return least;
  });
};

// Three cues to where a subject is, each scaled 0 to 1 and each measured against the border: how
// far each pixel's color is from the background's, and how much sharper and more saturated it is
// than most of the border.
const cues = (pixels: Pixels) => {
  const count = pixels.width * pixels.height;
  const ring = ringOf(pixels);
  const background = backgroundColors(pixels, ring);
  const { saturation, edges } = tones(pixels);

  const usualSaturation = rank(
    ring.map((at) => saturation[at]),
    USUAL,
  );

  const usualEdge = rank(
    ring.map((at) => edges[at]),
    USUAL,
  );

  const difference = new Float32Array(count);
  const sharp = new Float32Array(count);
  const vivid = new Float32Array(count);

  for (let at = 0; at < count; at++) {
    const [red, green, blue] = colorAt(pixels, at);

    difference[at] = distance([red, green, blue], background);
    sharp[at] = Math.max(0, edges[at] - usualEdge);
    vivid[at] = Math.max(0, saturation[at] - usualSaturation);
  }

  return {
    difference: scaled(eroded(difference, pixels.width), FULL.difference),
    sharp: scaled(sharp, FULL.sharp),
    vivid: scaled(vivid, FULL.vivid),
  };
};

/**
 * Where a picture's subject is, from its pixels alone: the weighted center of what stands out from
 * the background its border shows, by color most of all, then sharp detail and saturation.
 * `spread` says how concentrated that is: near 0 for one small subject on a plain ground, near 1
 * when it's spread evenly over the picture, as detail is in a landscape. Undefined when nothing
 * stands out at all.
 */
export const subjectCenter = (pixels: Pixels) => {
  const { width, height } = pixels;
  const { difference, sharp, vivid } = cues(pixels);
  const score = difference.map((value, at) => 0.5 * value + 0.3 * sharp[at] + 0.2 * vivid[at]);
  const mean = score.reduce((sum, value) => sum + value, 0) / score.length;
  let total = 0;
  let sumX = 0;
  let sumY = 0;
  let squareX = 0;
  let squareY = 0;

  // Only what stands out above the picture's average counts, by how far.
  for (let at = 0; at < score.length; at++) {
    const weight = score[at] - mean;

    if (weight <= 0) continue;

    const x = ((at % width) + 0.5) / width;
    const y = (Math.floor(at / width) + 0.5) / height;

    total += weight;
    sumX += weight * x;
    sumY += weight * y;
    squareX += weight * x * x;
    squareY += weight * y * y;
  }

  if (!(total > 0)) return undefined;

  const x = sumX / total;
  const y = sumY / total;

  const deviation = Math.max(
    Math.sqrt(Math.max(squareX / total - x * x, 0)),
    Math.sqrt(Math.max(squareY / total - y * y, 0)),
  );

  return { focus: [round(x), round(y)] as [x: number, y: number], spread: round(deviation / EVEN) };
};

/**
 * The center of a photo's subject, as `[x, y]` shares of it as shown, when one stands out clearly;
 * undefined when it doesn't. Reads any image `Bun.Image` decodes, shrunk to `SIDE` pixels.
 */
export const subjectFocus = async (image: Uint8Array) => {
  const png = await new Bun.Image(image, { maxPixels: MAX_PIXELS })
    .resize(SIDE, SIDE, { fit: 'inside', withoutEnlargement: true })
    .png({ compressionLevel: 0 })
    .bytes();

  const found = subjectCenter(decodePng(png));

  return found && found.spread <= SUBJECT_SPREAD ? found.focus : undefined;
};
