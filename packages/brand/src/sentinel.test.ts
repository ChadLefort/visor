import { expect, it } from 'bun:test';

import { SENTINEL_REACH } from './intro';
import { SENTINEL_PARTS, sentinelGrid, type SentinelTone, toneColor } from './sentinel';

const LENS = new Set<SentinelTone | undefined>(['void', 'glowdim', 'glow', 'spec']);

it('keeps the pupil inside the lens and leaves the body where it is when it looks around', () => {
  const centred = sentinelGrid();

  // The scan looks its reach either way, and the greeting a pixel less down and across.
  const read = SENTINEL_REACH - 1;

  for (const [x, y] of [
    [-SENTINEL_REACH, 0],
    [SENTINEL_REACH, 0],
    [-read, read],
    [read, read],
  ] as const) {
    const looking = sentinelGrid(x, y);

    looking.forEach((row, rowIndex) =>
      row.forEach((tone, column) => {
        const before = centred[rowIndex]?.[column];

        expect(LENS.has(before) ? LENS.has(tone) : tone === before).toBe(true);
      }),
    );
  }
});

it('moves the pupil a whole pixel at a time under a glint that stays put', () => {
  expect(sentinelGrid()[31]?.[32]).toBe('glow');
  expect(sentinelGrid(-3, 0)[31]?.[29]).toBe('glow');
  expect(sentinelGrid(-3, 0)[31]?.[34]).not.toBe('glow');
  expect(SENTINEL_PARTS.glint).toHaveLength(1);
  expect(
    sentinelGrid(3, 3)
      .flat()
      .filter((tone) => tone === 'spec'),
  ).toEqual(
    sentinelGrid()
      .flat()
      .filter((tone) => tone === 'spec'),
  );
});

it('mixes glowdim halfway from the accent to black, as the app does in CSS', () => {
  expect(toneColor('glow', '#4ec9b0')).toBe('#4ec9b0');
  expect(toneColor('glowdim', '#4ec9b0')).toBe('#276458');
});
