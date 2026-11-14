import { expect, test } from 'bun:test';

import { lookToward } from './sentinel-look';

test('the pupil looks toward a far point by whole pixels, inside the lens', () => {
  expect(lookToward({ x: 0, y: 0 }, { x: 1000, y: 0 })).toEqual({ x: 3, y: 0 });
  expect(lookToward({ x: 0, y: 0 }, { x: 0, y: -1000 })).toEqual({ x: 0, y: -3 });
});

test('the pupil stays centred on a point right over the eye', () => {
  expect(lookToward({ x: 100, y: 100 }, { x: 110, y: 105 })).toEqual({ x: 0, y: 0 });
});
