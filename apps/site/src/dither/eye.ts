import { speckle } from './dither';
import type { Dot } from './dither';

export interface Gaze {
  x: number;
  y: number;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

const BLINK_EVERY = 4.7;
const BLINK = 0.26;
const LOOK_FOR = 1.9;

export const glanceAt = (t: number): Gaze => {
  const step = Math.floor(t / LOOK_FOR);
  const turn = speckle(step * 7.3, 3.1) * Math.PI * 2;
  const far = speckle(step * 2.9, 8.7) > 0.3 ? 0.95 : 0;

  return { x: Math.cos(turn) * far, y: Math.sin(turn) * far * 0.7 };
};

const lidAt = (t: number) => {
  const into = t % BLINK_EVERY;

  return into < BLINK ? Math.sin((into / BLINK) * Math.PI) : 0;
};

const lit = (u: number, v: number, r: number) => 0.62 * Math.sqrt(1 - r * r) - 0.3 * u - 0.72 * v;

const shell = (u: number, v: number, r: number): Dot => {
  const groove = Math.abs(r - 0.86) < 0.012 || Math.abs(r - 0.58) < 0.01 ? 0.4 : 0;
  const turn = ((Math.atan2(v, u) / Math.PI) * 6 + 12.5) % 1;
  const bolt = Math.abs(turn - 0.5) < 0.035 && r > 0.88 && r < 0.96 ? 0.45 : 0;
  const grain = (speckle(Math.round(u * 160), Math.round(v * 160)) - 0.5) * 0.08;
  const above = Math.max(0.1, clamp(0.31 + lit(u, v, r) * 0.63 - groove - bolt + grain));
  const below = clamp((r - 0.62) / 0.38) ** 1.6 * clamp((v / r - 0.1) / 0.9) ** 1.2;

  return below > above * 0.8
    ? { light: clamp(0.14 + below * 0.62 - groove - bolt), ink: 'accent', behind: 'hollow' }
    : { light: above, ink: 'shell', behind: 'hollow' };
};

const lens = (u: number, v: number, gaze: Gaze, t: number): Dot => {
  const x = u - gaze.x * 0.13;
  const y = v - gaze.y * 0.13;
  const q = Math.hypot(x, y);

  if (Math.hypot(x + 0.095, y + 0.1) < 0.04) return { light: 1, ink: 'shell' };

  if (q < 0.1) return { light: 0.05, ink: 'accent', behind: 'shade' };

  if (q < 0.265) {
    const spokes = Math.sin(Math.atan2(y, x) * 22 + Math.sin(q * 40) * 1.4 + t * 0.5) * 0.13;

    return {
      light: clamp(1.05 - Math.abs(q - 0.15) * 4.2 + spokes),
      ink: 'accent',
      behind: 'shade',
    };
  }

  return {
    light: q < 0.3 ? 0.02 : clamp(0.42 - (q - 0.3) * 2.4),
    ink: 'accent',
    behind: 'shade',
  };
};

export const eyeAt = (u: number, v: number, gaze: Gaze, t: number): Dot | undefined => {
  const r = Math.hypot(u, v);

  if (r > 1) return undefined;

  if (r > 0.5) return shell(u, v, r);

  if (r > 0.455) {
    return { light: clamp(0.35 - lit(u, v, r) * 0.9), ink: 'shell', behind: 'shade' };
  }

  if (Math.abs(v) > 0.46 * (1 - lidAt(t))) {
    return { light: clamp(0.34 - v * 0.6 - u * 0.4), ink: 'shell', behind: 'shade' };
  }

  return lens(u, v, gaze, t);
};
