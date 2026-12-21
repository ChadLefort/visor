/** @vitest-environment happy-dom */
import { describe, expect, test } from 'bun:test';

import { act, renderHook } from '@testing-library/react';
import { stepBox } from '@visor/shared/grid/grid';
import type { GridBox, GridEditMode, GridShape } from '@visor/shared/grid/grid';

import { useGridEdit } from './grid-edit';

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

type GridEditOptions = Parameters<typeof useGridEdit<GridBox>>[0];

const gridOf = (width: number, height: number) => {
  const grid = document.createElement('div');

  grid.getBoundingClientRect = () => new DOMRect(0, 0, width, height);

  return grid;
};

const dragged = (
  options: GridEditOptions,
  offset: { x: number; y: number },
  { mode = 'move', grid = gridOf(0, 0) }: { mode?: GridEditMode; grid?: HTMLDivElement } = {},
) => {
  const { result } = renderHook(() => useGridEdit(options));

  result.current.grid.current = grid;
  act(() => result.current.handlers.move(box(), mode, offset));

  return result.current.dragged;
};

const framed = (shape: Required<GridShape>): GridEditOptions => ({
  ...shape,
  clamp: (card) => card,
  onChange: () => {},
});

const measured = (
  width: number,
  height: number,
  place?: GridEditOptions['place'],
): GridEditOptions => ({
  columns: 12,
  measure: () => ({ width, height }),
  clamp: clampEndless,
  ...(place ? { place } : {}),
  onChange: () => {},
});

describe('measuring cells', () => {
  test("divides the grid's box into its columns and rows", () => {
    expect(dragged(framed(FRAME), { x: 160, y: 80 }, { grid: gridOf(1280, 800) })).toEqual(
      box({ x: 4, y: 4 }),
    );
    expect(
      dragged(framed({ columns: 12, rows: 10 }), { x: 80, y: 80 }, { grid: gridOf(960, 400) }),
    ).toEqual(box({ x: 3, y: 5 }));
  });

  test('gives a pixel a cell while the grid has no size, so nothing divides by zero', () => {
    expect(dragged(framed(FRAME), { x: 3, y: 2 })).toEqual(box({ x: 5, y: 5 }));
  });

  test('hands a placing caller the pixels as cells, fractions kept, at any cell size', () => {
    const asDelta = (card: GridBox, { dx, dy }: { dx: number; dy: number }) => ({
      ...card,
      x: dx,
      y: dy,
    });

    expect(dragged(measured(80, 80, asDelta), { x: 120, y: -40 })).toEqual(
      box({ x: 1.5, y: -0.5 }),
    );
    expect(dragged(measured(60, 45, asDelta), { x: 30, y: 90 })).toEqual(box({ x: 0.5, y: 2 }));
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
  const cell = measured(60, 40);

  test('lands on the nearest whole cells the pointer moved', () => {
    const offset = { x: 100, y: 59 };

    expect(dragged(cell, offset)).toEqual(box({ x: 4, y: 4 }));
    expect(dragged(cell, offset, { mode: 'resize' })).toEqual(box({ w: 6, h: 3 }));
  });

  test('stays put until the pointer is past half a cell', () => {
    expect(dragged(cell, { x: 29, y: -19 })).toEqual(box());
  });

  test("goes through the caller's rules, and far down an endless grid", () => {
    expect(dragged(cell, { x: -600, y: 4000 })).toEqual(box({ x: 0, y: 103 }));
    expect(dragged(cell, { x: 0, y: -400 })).toEqual(box({ y: 0 }));
  });
});
