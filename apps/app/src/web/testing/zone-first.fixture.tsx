/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { getLocalTimeZone } from '@internationalized/date';

import { renderWebComponent } from '~/web/testing/render.fixture';

// The first of two files component-reset.test.ts runs in one process with TZ=UTC: it reads the
// zone before it renders in another, as an earlier file's code would.
it('reads dates in the zone it renders in, though the zone was read before', async () => {
  expect(getLocalTimeZone()).toBe('UTC');

  await renderWebComponent(<p>Honolulu</p>, { timeZone: 'Pacific/Honolulu' });

  expect(getLocalTimeZone()).toBe('Pacific/Honolulu');
  expect(new Date(0).getTimezoneOffset()).toBe(600);
});
