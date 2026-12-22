import { expect, test } from 'bun:test';

import {
  FRAME_FIT_CASES,
  FRAME_NIGHT_CASES,
  FRAME_NIGHT_OFFSET_CASES,
  FRAME_ROUTES,
  frameNightOffset,
  framePath,
  framePhotoCovers,
  isFrameNight,
} from './frame';

test("builds the frame's paths with each part encoded", () => {
  expect(framePath('stream')).toBe('/api/frame/stream');
  expect(framePath('todo', { id: 'a b/c' })).toBe('/api/frame/todos/a%20b%2Fc');
  expect(framePath('mediaArt', { id: 'media_player.den', version: 'v?1' })).toBe(
    '/api/frame/home/media-art/media_player.den/v%3F1',
  );

  for (const path of Object.values(FRAME_ROUTES)) expect(path).toMatch(/^(\/([\w-]+|:\w+))+$/);
});

test('tells the night hours, across midnight or within a day', () => {
  for (const { name, night, minute, dark } of FRAME_NIGHT_CASES) {
    expect(isFrameNight(minute, night), name).toBe(dark);
  }
});

test('moves the night clock a little each day and keeps it near the middle', () => {
  for (const { year, month, day, x, y } of FRAME_NIGHT_OFFSET_CASES) {
    expect(frameNightOffset(year, month, day)).toEqual({ x, y });
  }

  const offsets = Array.from({ length: 60 }, (_, day) => frameNightOffset(2026, 11, day + 1));

  for (const { x, y } of offsets) {
    expect(Math.abs(x)).toBeLessThanOrEqual(24);
    expect(Math.abs(y)).toBeLessThanOrEqual(12);
  }

  expect(new Set(offsets.map(({ x, y }) => `${x},${y}`)).size).toBeGreaterThan(30);
});

test('covers the screen with a photo only when that crops little', () => {
  for (const { name, photo, box, covers } of FRAME_FIT_CASES) {
    expect(framePhotoCovers(photo, box), name).toBe(covers);
  }
});
