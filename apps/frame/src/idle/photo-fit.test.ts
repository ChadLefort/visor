import { expect, it } from 'bun:test';

import { coverPosition, fitFor } from './photo-fit';

it('covers the screen only when that crops little, and always for fill', () => {
  const screen = { width: 1280, height: 800 };

  expect(fitFor({ width: 1440, height: 960 }, screen, 'fit')).toBe('cover');
  expect(fitFor({ width: 800, height: 1200 }, screen, 'fit')).toBe('contain');
  expect(fitFor({ width: 800, height: 1200 }, screen, 'fill')).toBe('cover');
});

it('crops a covering photo to put its focus in the middle, as far as the photo reaches', () => {
  const screen = { width: 1280, height: 800 };
  const tall = { width: 1600, height: 1200 };

  expect(coverPosition(tall, screen)).toEqual({ x: 50, y: 0 });
  expect(coverPosition({ width: 800, height: 1200 }, screen)).toEqual({ x: 50, y: 32.9 });
  expect(coverPosition(tall, screen, [0.5, 0.5])).toEqual({ x: 50, y: 50 });
  expect(coverPosition(tall, screen, [0.5, 0.55])).toEqual({ x: 50, y: 80 });
  expect(coverPosition(tall, screen, [0.5, 0.3])).toEqual({ x: 50, y: 0 });
  expect(coverPosition(tall, screen, [0.5, 0.9])).toEqual({ x: 50, y: 100 });

  const wide = { width: 2000, height: 800 };

  expect(coverPosition(wide, screen)).toEqual({ x: 50, y: 50 });
  expect(coverPosition(wide, screen, [0.6, 0.2])).toEqual({ x: 77.8, y: 50 });
  expect(coverPosition(wide, screen, [0.1, 0.2])).toEqual({ x: 0, y: 50 });
});
