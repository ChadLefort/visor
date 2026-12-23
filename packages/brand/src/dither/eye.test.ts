import { expect, test } from 'bun:test';

import { eyeAt } from './eye';

const AHEAD = { x: 0, y: 0 };

test('nothing is drawn outside the eye', () => {
  expect(eyeAt(0.8, 0.8, AHEAD, 0)).toBeUndefined();
  expect(eyeAt(0, 0.99, AHEAD, 0)).toBeDefined();
});

test('the shell is brightest up front, and the glow around it catches its edge', () => {
  const front = eyeAt(-0.2, -0.5, AHEAD, 0);
  const side = eyeAt(0.75, 0.3, AHEAD, 0);

  expect(front?.ink).toBe('shell');
  expect(front?.light).toBeGreaterThan((side?.light ?? 1) + 0.3);
  expect(eyeAt(0.5, 0.86, AHEAD, 0)?.ink).toBe('accent');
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
