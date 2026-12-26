import { clamp, speckle } from './grid';
import type { Dot } from './grid';

type EyeDot = Dot<'accent' | 'shell' | 'hollow' | 'shade'>;

export interface Gaze {
  x: number;
  y: number;
}

export const LENS = 0.455;
export const IRIS = 0.265;

const PUPIL = 0.1;
const SMALLEST_WITH_SPOKES = 30;

const BLINK_EVERY = 4.7;
export const BLINK = 0.26;
const LOOK_FOR = 1.9;

export const glanceAt = (t: number): Gaze => {
  const step = Math.floor(t / LOOK_FOR);
  const turn = speckle(step * 7.3, 3.1) * Math.PI * 2;
  const far = speckle(step * 2.9, 8.7) > 0.3 ? 0.95 : 0;

  return { x: Math.cos(turn) * far, y: Math.sin(turn) * far * 0.7 };
};

export const lidAt = (t: number) => {
  const into = t % BLINK_EVERY;

  return into < BLINK ? Math.sin((into / BLINK) * Math.PI) : 0;
};

const lit = (u: number, v: number, r: number) => 0.8 * Math.sqrt(1 - r * r) - 0.24 * u - 0.36 * v;

const shell = (u: number, v: number, r: number): EyeDot => {
  const groove = Math.abs(r - 0.86) < 0.012 || Math.abs(r - 0.58) < 0.01 ? 0.4 : 0;
  const turn = ((Math.atan2(v, u) / Math.PI) * 6 + 12.5) % 1;
  const bolt = Math.abs(turn - 0.5) < 0.035 && r > 0.88 && r < 0.96 ? 0.45 : 0;
  const grain = (speckle(Math.round(u * 160), Math.round(v * 160)) - 0.5) * 0.08;
  const front = Math.max(0.1, clamp(0.31 + lit(u, v, r) * 0.63 - groove - bolt + grain));
  const rim = clamp((r - 0.8) / 0.2) ** 1.4 * 0.5;

  return rim > front * 0.8
    ? { light: clamp(0.14 + rim * 0.62 - groove - bolt), ink: 'accent', behind: 'hollow' }
    : { light: front, ink: 'shell', behind: 'hollow' };
};

export const GLINT = 2;

export const lidLight = (u: number, v: number) => clamp(0.34 - v * 0.6 - u * 0.4);

export const lidded = (v: number, lid: number) => Math.abs(v) > 0.46 * (1 - lid);

export const lensLight = (u: number, v: number, gaze: Gaze, t: number, radius: number) => {
  const x = u - gaze.x * 0.13;
  const y = v - gaze.y * 0.13;
  const q = Math.hypot(x, y);

  const small = radius < SMALLEST_WITH_SPOKES;

  if (Math.hypot(x + 0.095, y + 0.1) < Math.max(0.04, 0.6 / radius)) return GLINT;

  if (q < PUPIL) return small ? 0 : 0.05;

  if (q < IRIS) {
    if (small) return 1;

    const spokes = Math.sin(Math.atan2(y, x) * 22 + Math.sin(q * 40) * 1.4 + t * 0.5) * 0.13;

    return clamp(1.05 - Math.abs(q - 0.15) * 4.2 + spokes);
  }

  return q < 0.3 ? 0.02 : clamp(0.42 - (q - 0.3) * 2.4);
};

export const eyeAt = (
  u: number,
  v: number,
  gaze: Gaze,
  t: number,
  radius = Infinity,
): EyeDot | undefined => {
  const r = Math.hypot(u, v);

  if (r > 1) return undefined;

  if (r > 0.5) return shell(u, v, r);

  if (r > LENS) {
    return { light: clamp(0.35 - lit(u, v, r) * 0.9), ink: 'shell', behind: 'shade' };
  }

  if (lidded(v, lidAt(t))) return { light: lidLight(u, v), ink: 'shell', behind: 'shade' };

  const light = lensLight(u, v, gaze, t, radius);

  return light === GLINT ? { light, ink: 'shell' } : { light, ink: 'accent', behind: 'shade' };
};
