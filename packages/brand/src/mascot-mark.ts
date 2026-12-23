import { eyeAt, IRIS, LENS } from './dither/eye';
import { litInk } from './dither/grid';

export const MASCOT_SIZE = 64;

export const MASCOT_SPHERE = 56;

export const MASCOT_INKS = {
  hollow: '#1b1f24',
  shell: '#eceef2',
  void: '#0f1114',
  glint: '#eceef2',
} as const;

export type MascotTone = keyof typeof MASCOT_INKS | 'rim' | 'glow';

export interface MascotLayer {
  tone: MascotTone;
  d: string;
}

interface Cell {
  x: number;
  y: number;
  from: number;
  ink: ReturnType<typeof litInk>;
}

const RADIUS = MASCOT_SPHERE / 2;
const START = (MASCOT_SIZE - MASCOT_SPHERE) / 2;
const AHEAD = { x: 0, y: 0 };
const EYE_OPEN_AT = 1;

const cells: Cell[] = Array.from({ length: MASCOT_SPHERE ** 2 }, (_, at) => {
  const column = at % MASCOT_SPHERE;
  const row = Math.floor(at / MASCOT_SPHERE);
  const u = (column + 0.5) / RADIUS - 1;
  const v = (row + 0.5) / RADIUS - 1;

  return {
    x: column + START,
    y: row + START,
    from: Math.hypot(u, v),
    ink: litInk(eyeAt(u, v, AHEAD, EYE_OPEN_AT, RADIUS), column, row),
  };
});

const pathOf = (has: (cell: Cell) => boolean) => {
  const runs: { x: number; y: number; width: number }[] = [];

  for (const cell of cells.filter(has)) {
    const last = runs.at(-1);

    if (last && last.y === cell.y && last.x + last.width === cell.x) last.width++;
    else runs.push({ x: cell.x, y: cell.y, width: 1 });
  }

  return runs.map(({ x, y, width }) => `M${x} ${y}h${width}v1h-${width}z`).join('');
};

const inLens = ({ from }: Cell) => from < LENS;
const isGlint = (cell: Cell) => inLens(cell) && cell.ink === 'shell';

export const MASCOT_LAYERS: readonly MascotLayer[] = [
  { tone: 'hollow', d: pathOf(({ from }) => from <= 1) },
  { tone: 'shell', d: pathOf((cell) => !inLens(cell) && cell.ink === 'shell') },
  { tone: 'rim', d: pathOf((cell) => !inLens(cell) && cell.ink === 'accent') },
  { tone: 'void', d: pathOf(inLens) },
  { tone: 'glow', d: pathOf((cell) => isGlint(cell) || (inLens(cell) && cell.ink === 'accent')) },
  { tone: 'glint', d: pathOf(isGlint) },
];

export const WIDE_IRIS = pathOf(({ from }) => from >= IRIS && from < IRIS + 2 / RADIUS);
