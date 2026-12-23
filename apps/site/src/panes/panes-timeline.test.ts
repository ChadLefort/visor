import { expect, test } from 'bun:test';

import { layoutAt, PANES_LOOP, PANES_REST, sharpAt } from './panes-timeline';

test('the browser and the terminal are in place before the picture turns sharp', () => {
  const turning = Array.from({ length: 200 }, (_, step) => (step / 200) * PANES_LOOP).find(
    (t) => sharpAt(t) > 0,
  );

  expect(layoutAt(turning ?? 0)).toEqual({ drag: undefined, browser: 1, terminal: 1 });
});

test('with reduced motion the real app shows', () => {
  expect(sharpAt(PANES_REST)).toBe(1);
});

test('the loop ends on the dots it starts with', () => {
  const end = PANES_LOOP - 0.01;

  expect(sharpAt(end)).toBe(sharpAt(0));
  expect(layoutAt(end)).toEqual(layoutAt(0));
});
