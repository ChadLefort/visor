import { speckle } from './grid';

interface Source {
  x: number;
  y: number;
  radius: number;
  span: number;
}

const nearness = (x: number, y: number, eye: Source) =>
  Math.max(0, 1 - Math.hypot(x - eye.x, y - eye.y) / eye.span);

export const haloAt = (x: number, y: number, eye: Source, open = 1) => {
  const near = nearness(x, y, eye);
  const away = Math.hypot(x - eye.x, y - eye.y);
  const rim = Math.exp(-Math.max(0, away - eye.radius) / (eye.radius * 0.24));

  if ((near ** 1.5 * 0.0265 + rim * 0.018) * open <= speckle(x * 5 + 1, y * 3 + 1)) {
    return undefined;
  }

  const uneven = 0.55 + speckle(y * 3 + 1, x * 5 + 1) * 0.6;

  return {
    ink: 'accent',
    strength: Math.min(1, (0.08 + near ** 1.9 * 0.44 + rim * 0.2) * open * uneven),
  } as const;
};

export const glowAt = (x: number, y: number, eye: Source) =>
  speckle(x * 3, y * 7) > 0.9985
    ? ({
        ink: speckle(y, x) < 0.5 ? 'dim' : 'accent',
        strength: 0.2 + nearness(x, y, eye) * 0.7,
      } as const)
    : haloAt(x, y, eye);
