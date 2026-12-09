import { test } from '@playwright/test';
import { appBuild } from '@visor/testing/browser/browser-builds.fixture';

import { buildFrame } from './build/bundle';

test('builds the frame', async () => {
  await buildFrame(appBuild('frame'));
});
