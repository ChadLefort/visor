import { expect, test } from 'bun:test';

import config from '../electrobun.config';

test('the Windows app carries no backend and no browser, and stays when its window closes', () => {
  const { copy, win } = config.build;

  expect(Object.values(copy).toSorted()).toEqual([
    'licenses/THIRD-PARTY-NOTICES.md',
    'linux-build.json',
    'visor.ico',
  ]);
  expect(win).toMatchObject({ defaultRenderer: 'native', bundleCEF: false, bundleWGPU: false });
  expect(config.runtime.exitOnLastWindowClosed).toBe(false);
});
