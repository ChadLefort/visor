/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { getLocalTimeZone } from '@internationalized/date';

import { renderWebComponent } from '~/web/testing/render.fixture';

// The second file, after zone-first.fixture.tsx in the same process: the first file's zone is gone.
it('starts in the run zone and reads dates in its own', async () => {
  expect(getLocalTimeZone()).toBe('UTC');
  expect(new Date(0).getTimezoneOffset()).toBe(0);

  await renderWebComponent(<p>Tokyo</p>, { timeZone: 'Asia/Tokyo' });

  expect(getLocalTimeZone()).toBe('Asia/Tokyo');
  expect(new Date(0).getTimezoneOffset()).toBe(-540);
});
