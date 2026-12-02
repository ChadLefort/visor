import { expect, it } from 'bun:test';

import { clip } from './text';

it('clips to the limit with an ellipsis, never through the middle of an emoji', () => {
  expect(clip('Short', 10)).toBe('Short');
  expect(clip('Add phone pushes', 8)).toBe('Add pho…');
  expect(clip('Ship 🚀 now', 7)).toBe('Ship …');
  expect(clip('Ship 🚀 now', 8)).toBe('Ship 🚀…');

  for (let max = 2; max < 12; max++) {
    expect(() => decodeURIComponent(encodeURIComponent(clip('ab🚀🚀🚀🚀', max)))).not.toThrow();
  }
});
