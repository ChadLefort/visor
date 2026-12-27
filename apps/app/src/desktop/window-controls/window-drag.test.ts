import { afterEach, beforeEach, expect, test, vi } from 'bun:test';

import { createWindowDrag } from './window-drag';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const setup = () => {
  const state = {
    frame: { x: 100, y: 50, width: 1000, height: 600 },
    restored: { x: 0, y: 0, width: 800, height: 500 },
    maximized: false,
    fullScreen: false,
    at: { x: 0, y: 0 },
    held: true,
  };

  const drag = createWindowDrag(
    {
      getFrame: () => state.frame,
      setFrame: (x, y, width, height) => {
        state.frame = { x, y, width, height };
      },
      setPosition: (x, y) => {
        state.frame = { ...state.frame, x, y };
      },
      isMaximized: () => state.maximized,
      unmaximize: () => {
        state.maximized = false;
        state.frame = state.restored;
      },
      isFullScreen: () => state.fullScreen,
    },
    { at: () => state.at, held: () => state.held },
  );

  const point = (x: number, y: number) => {
    state.at = { x, y };
    vi.advanceTimersByTime(20);
  };

  return { state, drag, point };
};

test('the window follows the pointer until the button is let go', () => {
  const f = setup();

  f.point(600, 60);
  f.drag('move');
  f.point(650, 90);
  expect(f.state.frame).toEqual({ x: 150, y: 80, width: 1000, height: 600 });
  f.point(20, 65);
  expect(f.state.frame).toMatchObject({ x: -480, y: 55 });

  f.state.held = false;
  f.point(30, 65);
  f.point(900, 900);
  expect(f.state.frame).toMatchObject({ x: -470, y: 55 });
});

test('a maximized window comes loose at its own size, held where it was grabbed', () => {
  const f = setup();

  f.state.frame = { x: 0, y: 0, width: 1600, height: 1000 };
  f.state.maximized = true;
  f.point(1200, 10);
  f.drag('move');
  f.point(1210, 40);

  expect(f.state.maximized).toBe(false);
  expect(f.state.frame).toEqual({ x: 610, y: 30, width: 800, height: 500 });
});

test.each([
  ['e', { width: 1030 }],
  ['s', { height: 620 }],
  ['w', { x: 130, width: 970 }],
  ['n', { y: 70, height: 580 }],
  ['ne', { y: 70, width: 1030, height: 580 }],
  ['sw', { x: 130, width: 970, height: 620 }],
] as const)('pulling the %s edge leaves the others where they are', (edge, changed) => {
  const f = setup();

  f.drag(edge);
  f.point(30, 20);
  expect(f.state.frame).toEqual({ x: 100, y: 50, width: 1000, height: 600, ...changed });
});

test('an edge pulled past the smallest size stops there, without moving the window', () => {
  const f = setup();

  f.drag('nw');
  f.point(3000, 3000);
  expect(f.state.frame).toEqual({ x: 700, y: 350, width: 400, height: 300 });
});

test('a window that fills the screen stays', () => {
  const f = setup();

  f.state.fullScreen = true;
  f.drag('move');
  f.point(300, 300);
  expect(f.state.frame).toMatchObject({ x: 100, y: 50 });
});
