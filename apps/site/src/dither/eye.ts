import { speckle } from './dither';
import type { Dot } from './dither';

export interface Gaze {
  x: number;
  y: number;
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

const shell = (u: number, v: number, r: number): Dot => {
  const light = -0.52 * u - 0.62 * v + 0.58 * Math.sqrt(1 - r * r);
  const groove = Math.abs(r - 0.86) < 0.012 || Math.abs(r - 0.58) < 0.01 ? 0.45 : 0;
  const turn = ((Math.atan2(v, u) / Math.PI) * 6 + 12.5) % 1;
  const bolt = Math.abs(turn - 0.5) < 0.035 && r > 0.88 && r < 0.96 ? 0.5 : 0;
  const grain = (speckle(Math.round(u * 160), Math.round(v * 160)) - 0.5) * 0.1;

  return {
    light: clamp(0.16 + light * 0.8 - groove - bolt + grain),
    ink: 'shell',
    behind: 'shade',
  };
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
    const light = -0.52 * u - 0.62 * v + 0.58 * Math.sqrt(1 - r * r);

    return { light: clamp(0.35 - light * 0.9), ink: 'shell', behind: 'shade' };
  }

  return lens(u, v, gaze, t);
};
