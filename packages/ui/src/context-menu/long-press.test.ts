/** @vitest-environment happy-dom */
import { afterEach, describe, expect, test, vi } from 'bun:test';

import { listenForLongPress } from './long-press';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();

  vi.useRealTimers();
});

const setup = () => {
  vi.useFakeTimers();

  const row = document.createElement('div');
  const menus: { x: number; y: number }[] = [];

  row.dataset.contextMenu = '';
  row.addEventListener('contextmenu', (event) =>
    menus.push({ x: event.clientX, y: event.clientY }),
  );
  document.body.append(row);
  cleanups.push(listenForLongPress(document), () => row.remove());

  const touch = (type: string, pointerId: number, clientX = 10, clientY = 10) =>
    row.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerId,
        pointerType: 'touch',
        isPrimary: true,
        clientX,
        clientY,
      }),
    );

  return { touch, menus, wait: (ms: number) => vi.advanceTimersByTime(ms) };
};

describe('a long press on something with a menu', () => {
  test('a touch that stays put opens the menu once, at the finger', () => {
    const { touch, menus, wait } = setup();

    touch('pointerdown', 1);
    touch('pointermove', 1, 14, 13);
    wait(500);
    wait(1000);

    expect(menus).toEqual([{ x: 10, y: 10 }]);
  });

  test('a scroll or an early lift is not a hold', () => {
    const { touch, menus, wait } = setup();

    touch('pointerdown', 1);
    touch('pointermove', 1, 10, 40);
    wait(500);

    touch('pointerdown', 2);
    touch('pointerup', 2);
    wait(500);

    expect(menus).toEqual([]);
  });

  test('another finger leaves the held one alone', () => {
    const { touch, menus, wait } = setup();

    touch('pointerdown', 1);
    touch('pointermove', 2, 90, 90);
    touch('pointerup', 2);
    wait(500);

    expect(menus).toHaveLength(1);
  });
});
