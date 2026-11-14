import { expect, test } from 'bun:test';

import {
  classify,
  pullOpens,
  pullProgress,
  releaseOpens,
  sheetWidth,
  startsInside,
} from './sheet-swipe';

test('the screen edges stay with iOS', () => {
  expect(startsInside(10, 390)).toBe(false);
  expect(startsInside(380, 390)).toBe(false);
  expect(startsInside(200, 390)).toBe(true);
});

test('a sideways swipe picks a sheet, a pull down the top bar the palette, a scroll nothing', () => {
  expect(classify(4, 3, false)).toBeUndefined();
  expect(classify(14, 2, false)).toBeUndefined();
  expect(classify(40, 6, false)).toBe('left');
  expect(classify(-40, 6, false)).toBe('right');
  expect(classify(5, 40, false)).toBe('none');
  expect(classify(5, 40, true)).toBe('palette');
  expect(classify(5, -40, true)).toBe('none');
  expect(classify(30, 25, false)).toBe('none');
  expect(classify(30, 18, false)).toBe('none');
});

test('a sheet opens past 40% of the way or on a flick', () => {
  const width = sheetWidth(390);

  expect(width).toBe(358);
  expect(releaseOpens(150, width, 0)).toBe(true);
  expect(releaseOpens(130, width, 0)).toBe(false);
  expect(releaseOpens(90, width, 0.2)).toBe(false);
  expect(releaseOpens(90, width, 0.8)).toBe(true);
  expect(releaseOpens(60, width, 2)).toBe(false);
});

test('the palette comes in with the pull and opens most of the way in or on a flick', () => {
  expect(pullProgress(-10)).toBe(0);
  expect(pullProgress(36)).toBe(0.5);
  expect(pullProgress(200)).toBe(1);
  expect(pullOpens(60, 0)).toBe(true);
  expect(pullOpens(40, 0.1)).toBe(false);
  expect(pullOpens(40, 0.6)).toBe(true);
  expect(pullOpens(10, 2)).toBe(false);
});
