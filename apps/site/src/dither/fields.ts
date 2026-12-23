import { speckle } from './dither';

export interface Shade {
  light: number;
  strength: number;
  dust?: boolean;
}

type Field = (x: number, y: number, width: number, height: number) => Shade | undefined;

const ease = (value: number) => value * value * (3 - 2 * value);

const blend = (from: number, to: number, share: number) => from + (to - from) * share;

const cloud = (x: number, y: number) => {
  const [column, row] = [Math.floor(x), Math.floor(y)];
  const [across, down] = [ease(x - column), ease(y - row)];

  return blend(
    blend(speckle(column, row), speckle(column + 1, row), across),
    blend(speckle(column, row + 1), speckle(column + 1, row + 1), across),
    down,
  );
};

const ground = (x: number, y: number) =>
  cloud(x / 90, y / 90) * 0.55 + cloud(x / 34, y / 34) * 0.3 + cloud(x / 13, y / 13) * 0.15;

const planet: Field = (x, y, width, height) => {
  const radius = Math.max(width * 0.95, height);
  const top = height * 0.46;
  const depth = radius - Math.hypot(x - width / 2, y - top - radius);
  const near = Math.max(0, 1 - Math.hypot(x - width / 2, (y - top) * 1.3) / (width * 0.75));

  if (depth < 0) {
    const haze = Math.max(0, 1 + depth / (height * 0.34)) ** 2 * 0.46;

    return { light: haze, strength: 0.14 + near ** 1.4 * 0.5 };
  }

  const edge = Math.exp(-depth / 13) * 0.62;
  const land = Math.exp(-depth / (height * 0.5)) * (0.08 + ground(x, y) * 0.5);

  return {
    light: Math.min(0.82, edge + land),
    strength: depth < 5 ? 0.4 + near * 0.7 : 0.24 + near * 0.3,
    dust: depth >= 5,
  };
};

const streams: Field = (x, y, _width, height) => {
  const bent = y + Math.sin(x / 74 + 0.6) * 20 + Math.sin(x / 31) * 5;
  const lane = Math.floor(bent / 5);
  const along = x + speckle(lane, 3) * 200;
  const dash = Math.floor(along / 34);
  const band = Math.exp(-(((bent - height / 2) / (height * 0.3)) ** 2));

  if (bent - lane * 5 >= 2 || (along % 34) / 34 > 0.25 + speckle(lane, dash) * 0.75) return;

  if (speckle(dash, lane * 1.7) > band * 0.62) return;

  return { light: 0.86, strength: 0.1 + speckle(lane, dash * 3.1) * 0.24 };
};

const beams: Field = (x, y, width, height) => {
  const [across, down] = [x - width / 2, y - height * 0.3];
  const far = Math.hypot(across, down) / Math.hypot(width / 2, height * 0.7);
  const ray = (0.5 + 0.5 * Math.cos(Math.atan2(down, across) * 26)) ** 2;

  return { light: ray * Math.max(0, 1 - far) ** 0.8 * 0.5, strength: 0.12 + (1 - far) * 0.4 };
};

const CUBE = 23;
const SIDES = [0.07, 0.24, 0.5];

const cubes: Field = (x, y, width, height) => {
  const row = (2 / 3) * (y / CUBE);
  const column = x / (CUBE * Math.sqrt(3)) - row / 2;
  const third = -column - row;
  let [a, b] = [Math.round(column), Math.round(row)];
  const c = Math.round(third);
  const [offA, offB, offC] = [Math.abs(a - column), Math.abs(b - row), Math.abs(c - third)];

  if (offA > offB && offA > offC) a = -b - c;
  else if (offB > offC) b = -a - c;

  if (speckle(a * 3.7, b * 5.3) < 0.42) return;

  const across = x - CUBE * Math.sqrt(3) * (a + b / 2);
  const down = y - CUBE * 1.5 * b;
  const turn = (Math.atan2(down, across) * 180) / Math.PI;
  const side = Math.floor(((turn + 390) % 360) / 120);
  const near = Math.max(0, 1 - Math.hypot(x / width - 0.5, y / height - 0.5) * 1.1);

  return { light: SIDES[side] ?? 0, strength: 0.12 + near * 0.3 };
};

const ripples: Field = (x, y, width, height) => {
  const far = Math.hypot(x - width / 2, y - height * 0.56);
  const ring = (0.5 + 0.5 * Math.cos(far / 7.5)) ** 2;

  return {
    light: ring * Math.exp(-far / (width * 0.42)) * 0.85,
    strength: 0.08 + Math.exp(-far / (width * 0.3)) * 0.6,
  };
};

const waves: Field = (x, y, width, height) => {
  const swell = Math.sin(x / 41) * 15 + Math.sin(x / 17 + 2) * 5;
  const crest = (0.5 + 0.5 * Math.sin((y + swell) / 6.5)) ** 3;
  const near = Math.max(0, 1 - Math.hypot(x / width - 0.5, y / height - 0.55) * 1.3);

  return { light: crest * (0.12 + near * 0.55), strength: 0.12 + near * 0.42 };
};

export const FIELDS = { planet, streams, beams, cubes, ripples, waves };

export type FieldName = keyof typeof FIELDS;
