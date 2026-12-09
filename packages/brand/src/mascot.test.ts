import { expect, it } from 'bun:test';

import { MASCOT_REACH, READ_REACH } from './intro';
import { MASCOT_PARTS, mascotGrid, toneColor } from './mascot';
import type { MascotTone } from './mascot';

const LENS = new Set<MascotTone | undefined>(['void', 'glowdim', 'glow', 'spec']);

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

it('moves the pupil a whole pixel at a time under a glint that stays put', () => {
  expect(mascotGrid()[31]?.[32]).toBe('glow');
  expect(mascotGrid(-3, 0)[31]?.[29]).toBe('glow');
  expect(mascotGrid(-3, 0)[31]?.[34]).not.toBe('glow');
  expect(MASCOT_PARTS.glint).toHaveLength(1);
  expect(
    mascotGrid(3, 3)
      .flat()
      .filter((tone) => tone === 'spec'),
  ).toEqual(
    mascotGrid()
      .flat()
      .filter((tone) => tone === 'spec'),
  );
});

it('mixes glowdim halfway from the accent to black, as the app does in CSS', () => {
  expect(toneColor('glow', '#4ec9b0')).toBe('#4ec9b0');
  expect(toneColor('glowdim', '#4ec9b0')).toBe('#276458');
  expect(toneColor('glowdim', 'var(--accent)')).toBe(
    'color-mix(in srgb, var(--accent) 50%, black)',
  );
});
