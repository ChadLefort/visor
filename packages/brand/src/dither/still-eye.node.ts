import { channels } from '@visor/shared/appearance/themes';
import type { Palette } from '@visor/shared/appearance/themes';

import { rgbaPng } from '../image.node';
import { STARTUP_MARK_SIZE } from '../mascot';
import { dotPaths } from './dot-paths';
import { eyeAt, LENS } from './eye';
import { eyeHalo } from './glow';
import { litInk } from './grid';
import { sentinelInks } from './inks';
import { STILL_EYE_CELLS } from './still-eye';

type Cell = { ink: Exclude<keyof ReturnType<typeof sentinelInks>, 'dim'>; lens: boolean };

const AHEAD = { x: 0, y: 0 };

const stillEyeAt = (cells: number, radius = cells * 0.49) => {
  const place = (cell: number) => (cell + 0.5 - cells / 2) / radius;

  return (x: number, y: number) => {
    const [u, v] = [place(x), place(y)];
    const ink = litInk(eyeAt(u, v, AHEAD, 0, radius), x, y);

    return ink && { ink, lens: Math.hypot(u, v) <= LENS };
  };
};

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

export const stillEye = () => {
  const at = stillEyeAt(STILL_EYE_CELLS);

  const cells = Array.from({ length: STILL_EYE_CELLS ** 2 }, (_, cell) =>
    at(cell % STILL_EYE_CELLS, Math.floor(cell / STILL_EYE_CELLS)),
  );

  const of = (ink: Cell['ink'], lens: boolean) =>
    rowsOf(cells, (cell) => cell.ink === ink && cell.lens === lens);

  const { columns, rows, below, at: haloAt } = eyeHalo(STARTUP_MARK_SIZE);

  return {
    ball: {
      hollow: rowsOf(cells, () => true),
      shade: of('shade', false),
      shell: of('shell', false),
      accent: of('accent', false),
    },
    lens: { across: STILL_EYE_CELLS * 0.49 * LENS, d: rowsOf(cells, ({ lens }) => lens) },
    pupil: { accent: of('accent', true), shell: of('shell', true) },
    halo: { columns, rows, below, paths: dotPaths({ columns, rows, at: haloAt }) },
  };
};

type StillEye = {
  palette: Palette;
  width: number;
  height: number;
  dot: number;
  cells?: number;
  radius?: number;
  filled?: boolean;
};

export const stillEyePng = ({
  palette,
  width,
  height,
  dot,
  cells = STILL_EYE_CELLS,
  radius,
  filled = false,
}: StillEye) => {
  const inks = sentinelInks({
    page: channels(palette.bg),
    text: channels(palette.text),
    dim: channels(palette.dim),
    accent: channels(palette.accent),
  });

  const at = stillEyeAt(cells, radius);
  const left = Math.round((width - cells * dot) / 2);
  const top = Math.round((height - cells * dot) / 2);
  const stride = width * 4 + 1;
  const rows = Buffer.alloc(stride * height);

  if (filled) {
    const empty = Buffer.alloc(stride);

    for (let x = 0; x < width; x++) empty.set([...channels(palette.bg), 255], 1 + x * 4);

    for (let y = 0; y < height; y++) empty.copy(rows, y * stride);
  }

  for (let y = 0; y < cells * dot; y++) {
    for (let x = 0; x < cells * dot; x++) {
      const cell = at(Math.floor(x / dot), Math.floor(y / dot));

      if (cell) rows.set([...inks[cell.ink], 255], (top + y) * stride + 1 + (left + x) * 4);
    }
  }

  return rgbaPng(width, height, rows);
};
