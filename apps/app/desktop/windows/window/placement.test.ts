import { expect, test } from 'bun:test';

import { placedOn } from './placement';

const size = { width: 1440, height: 960 };

test('a window opens in the middle of a large screen, and fills a small one down to the taskbar', () => {
  expect(placedOn({ workArea: { x: 0, y: 0, width: 2560, height: 1392 } }, size)).toEqual({
    x: 560,
    y: 216,
    width: 1440,
    height: 960,
  });
  expect(placedOn({ workArea: { x: 60, y: 0, width: 1220, height: 672 } }, size)).toEqual({
    x: 60,
    y: 0,
    width: 1220,
    height: 672,
  });
});
