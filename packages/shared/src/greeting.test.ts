import { expect, it } from 'bun:test';

import { dayPart } from './greeting';

it('greets the morning until noon and the evening from five', () => {
  expect([0, 11, 12, 16, 17, 23].map(dayPart)).toEqual([
    'Morning',
    'Morning',
    'Afternoon',
    'Afternoon',
    'Evening',
    'Evening',
  ]);
});
