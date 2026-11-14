import { expect, it } from 'bun:test';

import { fitted, gridArea } from './layout';

it('keeps cards inside the grid and below a tab header', () => {
  expect(fitted({ id: 'a', kind: 'clock', x: 14, y: 0, w: 6, h: 12 }, true)).toEqual({
    x: 14,
    y: 1,
    w: 2,
    h: 9,
  });
  expect(fitted({ id: 'a', kind: 'clock', x: 0, y: 0, w: 5, h: 3 }, false)).toEqual({
    x: 0,
    y: 0,
    w: 5,
    h: 3,
  });
  expect(gridArea({ x: 6, y: 1, w: 5, h: 6 })).toEqual({
    gridColumn: '7 / span 5',
    gridRow: '2 / span 6',
  });
});
