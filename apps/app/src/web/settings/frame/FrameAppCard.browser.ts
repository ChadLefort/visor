import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

import { openHeldSection, rememberCounts } from '../settings-layout.fixture';
import { frameBackend, frameUpdatable } from './frame-settings-backend.fixture';
import { REMEMBERED_TABS } from './remembered-tabs';

const name = frameUpdatable.devices[0]?.name ?? '';

const appBoxes = (page: Page) =>
  page.evaluate(() =>
    ['.sp-app', '.sp-app-frames .sp-where', '.sp-app .button, .sp-app .bone-box'].map((selector) =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { width, height } = element.getBoundingClientRect();

        return [Math.round(width), Math.round(height)];
      }),
    ),
  );

test('Settings, Frame keeps the frame app card and its frames the same size while it loads', async ({
  page,
  openFixture,
}) => {
  await rememberCounts(page, {
    'frame:devices': frameUpdatable.devices.length,
    [REMEMBERED_TABS]: frameUpdatable.layout.tabs.length,
  });

  const release = await openHeldSection(
    page,
    openFixture,
    'frame',
    frameBackend([], frameUpdatable),
  );

  await expect(page.locator('.sp-app .bone').first()).toBeVisible();

  const [card, rows, controls] = await appBoxes(page);

  release();
  await expect(page.locator('[aria-busy="true"], .bone')).toHaveCount(0);
  await expect(page.getByRole('button', { name: `Update ${name}` })).toBeEnabled();

  const [loadedCard, loadedRows, loadedControls] = await appBoxes(page);

  expect({ card: loadedCard, rows: loadedRows }).toEqual({ card, rows });
  expect(loadedControls?.map(([, height]) => height)).toEqual(
    controls?.map(([, height]) => height),
  );
});
