import { speckle } from './grid';

interface Source {
  x: number;
  y: number;
  radius: number;
  span: number;
}

export const glowAt = (x: number, y: number, eye: Source) => {
  const away = Math.hypot(x - eye.x, y - eye.y);
  const near = Math.max(0, 1 - away / eye.span);
  const rim = Math.exp(-Math.max(0, away - eye.radius) / (eye.radius * 0.24));

  if (speckle(x * 3, y * 7) > 0.9985) {
    return { ink: speckle(y, x) < 0.5 ? 'dim' : 'accent', strength: 0.2 + near * 0.7 } as const;
  }

  if (near ** 1.5 * 0.0265 + rim * 0.018 <= speckle(x * 5 + 1, y * 3 + 1)) return undefined;

  const uneven = 0.55 + speckle(y * 3 + 1, x * 5 + 1) * 0.6;

  return {
    ink: 'accent',
    strength: Math.min(1, (0.08 + near ** 1.9 * 0.44 + rim * 0.2) * uneven),
  } as const;
};
