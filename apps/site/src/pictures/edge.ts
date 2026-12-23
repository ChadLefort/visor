import { clamp } from '../dither/dither';
import type { Dot } from '../dither/dither';
import type { Scene } from '../dither/DotCanvas';

const MARGIN = 14;
const REACH = 12;
const BEZEL = 4;

interface Edge {
  corner: number;
  bezel?: boolean;
}

const bezelAt = (away: number, x: number, y: number, span: number): Dot => ({
  light: away < 0.8 ? 0 : clamp(1.02 - ((x + y) / span) * 0.6 - Math.max(0, away - 2) * 0.3),
  ink: 'shell',
  behind: 'hollow',
});

export const edgeOf =
  ({ corner, bezel = false }: Edge): Scene =>
  (columns, rows) => {
    const [middleX, middleY] = [columns / 2, rows / 2];
    const [halfX, halfY] = [middleX - MARGIN - corner, middleY - MARGIN - corner];
    const from = bezel ? BEZEL : 0;

    return (x, y) => {
      const across = Math.max(Math.abs(x + 0.5 - middleX) - halfX, 0);
      const down = Math.max(Math.abs(y + 0.5 - middleY) - halfY, 0);
      const away = Math.hypot(across, down) - corner;

      if (away < -2) return undefined;

      if (bezel && away < BEZEL) return bezelAt(away, x, y, columns + rows);

      const near = 1 - (away - from) / REACH;

      return near > 0 ? { light: near ** 2 * 0.08, ink: 'hot' } : undefined;
    };
  };
