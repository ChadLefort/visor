import { speckle } from './grid';

export interface Source {
  x: number;
  y: number;
  radius: number;
  span: number;
}

const nearness = (x: number, y: number, eye: Source) =>
  Math.max(0, 1 - Math.hypot(x - eye.x, y - eye.y) / eye.span);

export const glowDot = (x: number, y: number, eye: Source) => {
  const near = nearness(x, y, eye);
  const away = Math.hypot(x - eye.x, y - eye.y);
  const rim = Math.exp(-Math.max(0, away - eye.radius) / (eye.radius * 0.24));
  const uneven = 0.55 + speckle(y * 3 + 1, x * 5 + 1) * 0.6;

  return {
    needs: speckle(x * 5 + 1, y * 3 + 1) / (near ** 1.5 * 0.0265 + rim * 0.018),
    strength: (0.08 + near ** 1.9 * 0.44 + rim * 0.2) * uneven,
  };
};

export const haloAt = (x: number, y: number, eye: Source, open = 1) => {
  const { needs, strength } = glowDot(x, y, eye);

  if (open <= needs) return undefined;

  return { ink: 'accent', strength: Math.min(1, strength * open) } as const;
};

const HALO = { reach: 3.3, below: 16, fade: 5 };

export const GLOW_DOT = 3;

export const eyeHalo = (size: number) => {
  const radius = size / 2 / GLOW_DOT;
  const columns = Math.ceil((size * HALO.reach) / GLOW_DOT);
  const rows = Math.ceil((size * (HALO.reach + 1)) / 2 / GLOW_DOT + HALO.below / GLOW_DOT);

  const eye = {
    x: columns / 2 - 0.5,
    y: rows - HALO.below / GLOW_DOT - radius - 0.5,
    radius,
    span: radius * HALO.reach,
  };

  return {
    columns,
    rows,
    below: HALO.below,
    at: (x: number, y: number) => haloAt(x, y, eye, Math.min(1, (rows - y) / HALO.fade)),
  };
};

const strayAt = (x: number, y: number) => {
  if (speckle(x * 3, y * 7) <= 0.9985) return undefined;

  return { ink: speckle(y, x) < 0.5 ? 'dim' : 'accent', strength: 0.2 } as const;
};

export const glowAt = (x: number, y: number, eye: Source) => {
  const stray = strayAt(x, y);

  return stray
    ? { ink: stray.ink, strength: stray.strength + nearness(x, y, eye) * 0.7 }
    : haloAt(x, y, eye);
};

const HEADER = 17;

export const looseAt = (x: number, y: number) => (y > HEADER ? strayAt(x, y) : undefined);
