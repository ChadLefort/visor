import { expect, it } from 'bun:test';

import { type Swipe, SWIPE_DISTANCE, swipeProgress, swipeStep } from './swipe';

// Feeds a gesture's wheel events and returns where it went, if anywhere.
const run = (events: [number, number][], scrollsTowards = false) => {
  let swipe: Swipe | undefined;
  const went: string[] = [];

  for (const [deltaX, deltaY] of events) {
    const step = swipeStep(swipe, deltaX, deltaY, () => scrollsTowards);

    swipe = step.swipe;

    if (step.go) went.push(step.go);
  }

  return { swipe, went };
};

it('goes back on a rightward swipe and forward on a leftward one, once per gesture', () => {
  expect(run(Array.from({ length: 20 }, () => [-30, 1])).went).toEqual(['back']);
  expect(run(Array.from({ length: 20 }, () => [30, 0])).went).toEqual(['forward']);
  expect(
    run([
      [-40, 0],
      [-40, 0],
    ]).went,
  ).toEqual([]);
});

it('leaves vertical scrolling and inner horizontal scrolling alone', () => {
  expect(
    run([[2, 40], ...Array.from({ length: 20 }, (): [number, number] => [-30, 0])]).went,
  ).toEqual([]);
  expect(
    run(
      Array.from({ length: 20 }, () => [-30, 0]),
      true,
    ).went,
  ).toEqual([]);
});

it('fills the arrow as the swipe nears the distance', () => {
  expect(swipeProgress(run([[-SWIPE_DISTANCE / 2, 0]]).swipe)).toBe(0.5);
  expect(swipeProgress(run([[-SWIPE_DISTANCE * 2, 0]]).swipe)).toBe(1);
  expect(swipeProgress(run([[0, 40]]).swipe)).toBe(0);
  expect(swipeProgress(undefined)).toBe(0);
});
