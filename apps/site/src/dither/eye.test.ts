import { expect, test } from 'bun:test';

import { eyeAt } from './eye';

const AHEAD = { x: 0, y: 0 };

test('nothing is drawn outside the eye', () => {
  expect(eyeAt(0.8, 0.8, AHEAD, 0)).toBeUndefined();
  expect(eyeAt(0, 0.99, AHEAD, 0)).toBeDefined();
});

test('light falls from above, and the planet lights the underside', () => {
  const top = eyeAt(-0.1, -0.75, AHEAD, 0);
  const side = eyeAt(0.75, 0.1, AHEAD, 0);

  expect(top?.ink).toBe('shell');
  expect(top?.light).toBeGreaterThan((side?.light ?? 1) + 0.3);
  expect(eyeAt(0.02, 0.97, AHEAD, 0)?.ink).toBe('accent');
});

test('the lid closes over the pupil and opens again', () => {
  expect(eyeAt(0.2, 0.2, AHEAD, 0.13)?.ink).toBe('shell');
  expect(eyeAt(0.2, 0.2, AHEAD, 1)?.ink).toBe('accent');
});

test('the pupil moves toward what it looks at', () => {
  const pupil = 0.05;

  expect(eyeAt(0, 0, AHEAD, 0)?.light).toBe(pupil);
  expect(eyeAt(0.13, 0, AHEAD, 0)?.light).not.toBe(pupil);
  expect(eyeAt(0.13, 0, { x: 1, y: 0 }, 0)?.light).toBe(pupil);
});
