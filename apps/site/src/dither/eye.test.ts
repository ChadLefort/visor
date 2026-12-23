import { expect, test } from 'bun:test';

import { eyeAt } from './eye';

const AHEAD = { x: 0, y: 0 };

test('nothing is drawn outside the eye', () => {
  expect(eyeAt(0.8, 0.8, AHEAD, 0)).toBeUndefined();
  expect(eyeAt(0, 0.99, AHEAD, 0)).toBeDefined();
});

test('the shell is lit from the upper left', () => {
  const lit = eyeAt(-0.5, -0.5, AHEAD, 0)?.light ?? 0;
  const dark = eyeAt(0.5, 0.5, AHEAD, 0)?.light ?? 1;

  expect(lit).toBeGreaterThan(dark + 0.4);
});

test('the pupil moves toward what it looks at', () => {
  const pupil = 0.05;

  expect(eyeAt(0, 0, AHEAD, 0)?.light).toBe(pupil);
  expect(eyeAt(0.13, 0, AHEAD, 0)?.light).not.toBe(pupil);
  expect(eyeAt(0.13, 0, { x: 1, y: 0 }, 0)?.light).toBe(pupil);
});
