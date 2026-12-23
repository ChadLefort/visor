import { STARTUP_MARK_SIZE } from '../mascot';
import { dotPaths } from './dot-paths';
import { eyeAt, LENS } from './eye';
import { eyeHalo } from './glow';
import { litInk } from './grid';
import type { sentinelInks } from './inks';

type EyeInk = Exclude<keyof ReturnType<typeof sentinelInks>, 'dim'>;

const AHEAD = { x: 0, y: 0 };

export const stillEyeAt = (cells: number, radius = cells * 0.49) => {
  const place = (cell: number) => (cell + 0.5 - cells / 2) / radius;

  return (x: number, y: number) => {
    const [u, v] = [place(x), place(y)];
    const ink = litInk(eyeAt(u, v, AHEAD, 0, radius), x, y);

    return ink && { ink, lens: Math.hypot(u, v) <= LENS };
  };
};

export const EYE_DOT = 2;

export const STILL_HALO = eyeHalo(STARTUP_MARK_SIZE);

let halo: ReturnType<typeof dotPaths> | undefined;

export const stillHaloPaths = () => (halo ??= dotPaths(STILL_HALO));

export const STILL_EYE_CELLS = STARTUP_MARK_SIZE / EYE_DOT;

export type StillEyePath = { ink: EyeInk; d: string };

type Cell = { ink: EyeInk; lens: boolean };

const rowsOf = (cells: (Cell | undefined)[], picks: (cell: Cell) => boolean) => {
  let d = '';

  for (let at = 0; at < cells.length; at++) {
    const start = at;
    const row = Math.floor(at / STILL_EYE_CELLS);
    const end = (row + 1) * STILL_EYE_CELLS;

    for (let cell = cells[at]; at < end && cell && picks(cell); cell = cells[at]) at++;

    if (at > start) d += `M${start - row * STILL_EYE_CELLS} ${row}h${at - start}`;

    if (at === end) at--;
  }

  return d;
};

const draw = () => {
  const at = stillEyeAt(STILL_EYE_CELLS);

  const cells = Array.from({ length: STILL_EYE_CELLS ** 2 }, (_, cell) =>
    at(cell % STILL_EYE_CELLS, Math.floor(cell / STILL_EYE_CELLS)),
  );

  const of = (ink: EyeInk, lens: boolean): StillEyePath => ({
    ink,
    d: rowsOf(cells, (cell) => cell.ink === ink && cell.lens === lens),
  });

  return {
    ball: [
      { ink: 'hollow', d: rowsOf(cells, () => true) },
      of('shade', false),
      of('shell', false),
      of('accent', false),
    ] satisfies StillEyePath[],
    lens: { across: STILL_EYE_CELLS * 0.49 * LENS, d: rowsOf(cells, ({ lens }) => lens) },
    pupil: [of('accent', true), of('shell', true)],
  };
};

let drawn: ReturnType<typeof draw> | undefined;

export const stillEyePaths = () => (drawn ??= draw());
