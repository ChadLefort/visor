import { expect, test } from 'bun:test';

import { foundFrom } from './sharing-adverts';
import adverts from './sharing-adverts.fixtures.json';

// The iPhone app's NearbyVisor reads the same adverts.
test.each(adverts)('an advert: $name', ({ service, txt, found }) => {
  const parsed: unknown = foundFrom(
    service,
    Object.entries(txt).map(([key, value]) => `${key}=${value}`),
  );

  expect(parsed).toEqual(found ?? undefined);
});
