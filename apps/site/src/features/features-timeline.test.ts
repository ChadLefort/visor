import { expect, test } from 'bun:test';

import { FEATURES } from './feature-list';
import { FEATURES_LOOP, momentAt } from './features-timeline';

test('every feature gets its turn, in the order of the list', () => {
  const shown = Array.from(
    { length: 2000 },
    (_, step) => momentAt((step / 2000) * FEATURES_LOOP).to,
  );

  expect([...new Set(shown)]).toEqual([-1, ...FEATURES.keys()]);
});
