import type { Dot } from '../dither/dither';
import type { Scene } from '../dither/DotCanvas';
import type { Ink } from '../dither/inks';
import type { NeedKind, NeedsItem } from './needs-timeline';
import { placeAt, wipeAt } from './needs-timeline';

export const ROW = 21;

const ORB = 8;
const ORB_AT = 12;
const HALO = 1.3;
const BAND = 26;

const MARKS: Record<NeedKind, { ink: Ink; glyph: readonly string[] }> = {
  question: { ink: 'yellow', glyph: ['.###.', '#...#', '...#.', '..#..', '.....', '..#..'] },
  publish: { ink: 'accent', glyph: ['..#..', '.###.', '#.#.#', '..#..', '..#..', '..#..'] },
  failing: { ink: 'red', glyph: ['#...#', '##.##', '.###.', '.###.', '##.##', '#...#'] },
  conflicts: { ink: 'orange', glyph: ['..#..', '..#..', '..#..', '..#..', '.....', '..#..'] },
  review: { ink: 'purple', glyph: ['.....', '.###.', '#.#.#', '#.#.#', '.###.', '.....'] },
  merge: { ink: 'green', glyph: ['.....', '....#', '...##', '#.##.', '###..', '.#...'] },
  disk: { ink: 'blue', glyph: ['#####', '.....', '#####', '.....', '#####', '.....'] },
};

const orbIn = (u: number, v: number, kind: NeedKind): Dot | undefined => {
  const r = Math.hypot(u, v) / ORB;

  const { ink, glyph } = MARKS[kind];

  if (r > 1) return r < HALO ? { light: (HALO - r) * 0.9, ink } : undefined;

  if (glyph[v + 3]?.[u + 2] === '#') return { light: 1, ink: 'shade' };

  const front = 0.7 * Math.sqrt(1 - r * r) - (0.28 * u + 0.5 * v) / ORB;

  return { light: 0.42 + front * 0.6, ink, behind: 'hollow' };
};

const edgeIn = (x: number, columns: number, share: number) => {
  if (share <= 0 || share >= 1) return 0;

  const away = share * (columns + BAND * 2) - BAND - x;

  return Math.max(0, 1 - Math.abs(away) / BAND) ** 1.3;
};

export const needDots =
  (items: NeedsItem[], t: number): Scene =>
  (columns) => {
    const rows = items.map((item) => ({
      item,
      top: Math.round(placeAt(item, t) * ROW),
      ...wipeAt(item, t),
    }));

    return (x, y) => {
      for (const { item, top, shown, gone } of rows) {
        const down = y - top;

        if (down < 1 || down >= ROW - 1) continue;

        const { ink } = MARKS[item.kind];
        const band = Math.max(edgeIn(x, columns, shown), edgeIn(x, columns, gone)) * 0.95;
        const past = x < gone * (columns + BAND * 2) - BAND;
        const here = !past && x < shown * (columns + BAND * 2) - BAND;

        const orb = here ? orbIn(x - ORB_AT, down - Math.floor(ROW / 2), item.kind) : undefined;

        return orb && orb.light > band ? orb : { light: band, ink };
      }

      return undefined;
    };
  };
