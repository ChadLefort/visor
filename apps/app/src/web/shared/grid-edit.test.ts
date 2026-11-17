import { describe, expect, test } from 'bun:test';

import {
  cellAt,
  cellDelta,
  cellSize,
  type GridBox,
  type GridShape,
  snapBox,
  stepBox,
} from './grid-edit';

// The frame's 16 by 10 screen, and a grid like Home's: 12 columns that grow down without end.
const FRAME: Required<GridShape> = { columns: 16, rows: 10 };
const ENDLESS: GridShape = { columns: 12 };

// Home's rules, as a caller passes them: inside the columns and below the top, however far down.
const clampEndless = ({ x, y, w, h }: GridBox): GridBox => {
  const width = Math.min(Math.max(1, w), 12);

  return {
    x: Math.min(Math.max(0, x), 12 - width),
    y: Math.max(0, y),
    w: width,
    h: Math.max(1, h),
  };
};

const box = (overrides: Partial<GridBox> = {}): GridBox => ({
  x: 2,
  y: 3,
  w: 4,
  h: 2,
  ...overrides,
});

describe('measuring cells', () => {
  test("divides the grid's box into its columns and rows", () => {
    expect(cellSize({ width: 1280, height: 800 }, FRAME)).toEqual({ width: 80, height: 80 });
    expect(cellSize({ width: 960, height: 400 }, { columns: 12, rows: 5 })).toEqual({
      width: 80,
      height: 80,
    });
  });

  test('gives a pixel a cell while the grid has no size, so nothing divides by zero', () => {
    expect(cellSize({ width: 0, height: 0 }, FRAME)).toEqual({ width: 1, height: 1 });
  });

  test('turns pixels into cells, fractions kept, at any cell size', () => {
    expect(cellDelta({ x: 120, y: -40 }, { width: 80, height: 80 })).toEqual({ dx: 1.5, dy: -0.5 });
    expect(cellDelta({ x: 30, y: 90 }, { width: 60, height: 45 })).toEqual({ dx: 0.5, dy: 2 });
  });

  test('finds the cell under a point by the cell it is inside, not the nearest line', () => {
    expect(cellAt({ x: 79, y: 159 }, { width: 80, height: 80 })).toEqual({ x: 0, y: 1 });
    expect(cellAt({ x: 80, y: 4000 }, { width: 80, height: 80 })).toEqual({ x: 1, y: 50 });
  });
});

describe('stepping a box by whole cells', () => {
  test('a key moves it a cell, and the caller keeps it on the grid', () => {
    expect(stepBox(box(), { dx: 1, dy: 0 }, 'move', ENDLESS)).toEqual(box({ x: 3 }));
    expect(clampEndless(stepBox(box({ x: 0 }), { dx: -1, dy: 0 }, 'move', ENDLESS))).toEqual(
      box({ x: 0 }),
    );
    expect(clampEndless(stepBox(box({ x: 8 }), { dx: 1, dy: 0 }, 'move', ENDLESS))).toEqual(
      box({ x: 8 }),
    );
  });

  test('Shift and a key grows it from its top left, at least a cell and inside the columns', () => {
    expect(stepBox(box(), { dx: 1, dy: 1 }, 'resize', ENDLESS)).toEqual(box({ w: 5, h: 3 }));
    expect(stepBox(box({ w: 1, h: 1 }), { dx: -1, dy: -1 }, 'resize', ENDLESS)).toEqual(
      box({ w: 1, h: 1 }),
    );
    expect(stepBox(box({ x: 8 }), { dx: 3, dy: 0 }, 'resize', ENDLESS)).toEqual(
      box({ x: 8, w: 4 }),
    );
  });

  test('with rows that have no end, a box moves and grows down as far as it is taken', () => {
    expect(stepBox(box({ y: 400 }), { dx: 0, dy: 1 }, 'move', ENDLESS)).toEqual(box({ y: 401 }));
    expect(stepBox(box({ y: 400 }), { dx: 0, dy: 30 }, 'resize', ENDLESS)).toEqual(
      box({ y: 400, h: 32 }),
    );
  });

  test("with rows that end, growing stops at the grid's foot", () => {
    expect(stepBox(box({ y: 7 }), { dx: 0, dy: 5 }, 'resize', FRAME)).toEqual(box({ y: 7, h: 3 }));
  });

  test('keeps what else the card carries', () => {
    expect(stepBox({ ...box(), id: 'clock' }, { dx: 1, dy: 1 }, 'move', ENDLESS)).toEqual({
      ...box({ x: 3, y: 4 }),
      id: 'clock',
    });
  });
});

describe('snapping a drag', () => {
  const cell = { width: 60, height: 40 };

  test('lands on the nearest whole cells the pointer moved', () => {
    const drag = cellDelta({ x: 100, y: 59 }, cell);

    expect(snapBox(box(), drag, 'move', ENDLESS, clampEndless)).toEqual(box({ x: 4, y: 4 }));
    expect(snapBox(box(), drag, 'resize', ENDLESS, clampEndless)).toEqual(box({ w: 6, h: 3 }));
  });

  test('stays put until the pointer is past half a cell', () => {
    expect(
      snapBox(box(), cellDelta({ x: 29, y: -19 }, cell), 'move', ENDLESS, clampEndless),
    ).toEqual(box());
  });

  test("goes through the caller's rules, and far down an endless grid", () => {
    const far = cellDelta({ x: -600, y: 4000 }, cell);

    expect(snapBox(box(), far, 'move', ENDLESS, clampEndless)).toEqual(box({ x: 0, y: 103 }));
    expect(
      snapBox(box(), cellDelta({ x: 0, y: -400 }, cell), 'move', ENDLESS, clampEndless),
    ).toEqual(box({ y: 0 }));
  });
});
