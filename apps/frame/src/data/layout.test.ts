import { expect, it } from 'bun:test';

import { gridArea } from './layout';

it('places a card by its grid lines', () => {
  expect(gridArea({ x: 6, y: 1, w: 5, h: 6 })).toEqual({
    gridColumn: '7 / span 5',
    gridRow: '2 / span 6',
  });
});
