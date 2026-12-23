import { expect, it } from 'bun:test';

import { MASCOT_REACH, READ_REACH } from './intro';
import { MASCOT_PARTS, mascotGrid } from './mascot';
import type { MascotTone } from './mascot-mark';

const LENS = new Set<MascotTone | undefined>(['void', 'glow', 'glint']);

it('keeps the pupil inside the lens and leaves the body where it is when it looks around', () => {
  const centred = mascotGrid();

  for (const [x, y] of [
    [-MASCOT_REACH, 0],
    [MASCOT_REACH, 0],
    [-READ_REACH, READ_REACH],
    [READ_REACH, READ_REACH],
  ] as const) {
    const looking = mascotGrid(x, y);

    looking.forEach((row, rowIndex) =>
      row.forEach((tone, column) => {
        const before = centred[rowIndex]?.[column];

        expect(LENS.has(before) ? LENS.has(tone) : tone === before).toBe(true);
      }),
    );
  }
});

const accentCells = (x = 0, y = 0) =>
  mascotGrid(x, y).flatMap((row, rowIndex) =>
    row.flatMap((tone, column) => (tone === 'glow' ? [`${column - x},${rowIndex - y}`] : [])),
  );

it('moves the pupil a whole pixel at a time under a glint that stays put', () => {
  const ahead = new Set(accentCells());

  expect(mascotGrid()[32]?.[36]).toBe('glow');
  expect(accentCells(-3, 0).filter((cell) => !ahead.has(cell)).length).toBeLessThanOrEqual(4);
  expect(MASCOT_PARTS.glint).toHaveLength(1);
  expect(
    mascotGrid(3, 3)
      .flat()
      .filter((tone) => tone === 'glint'),
  ).toEqual(
    mascotGrid()
      .flat()
      .filter((tone) => tone === 'glint'),
  );
});
