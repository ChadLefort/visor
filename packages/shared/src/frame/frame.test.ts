import { expect, test } from 'bun:test';

import { FRAME_NIGHT_CASES, FRAME_ROUTES, framePath, isFrameNight } from './frame';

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
