import { visibleSections } from '@visor/app/src/web/settings/sections';

import { visit } from '../demo.fixture';
import { OUTSIDE_CONTAINER, VISUAL } from './capture.fixture';
import { capturePart, expect, test } from './screen.fixture';

test.skip(!VISUAL, OUTSIDE_CONTAINER);

// oxlint-disable-next-line visor/comments -- the demo has no Home Assistant for Frame to reach
// The Mac app's own sections need the app itself. Frame follows Home Assistant over a live socket,
// which the demo has no stand-in for, so the run's isolation guard stops the demo when it reaches
// for its made-up host.
const CAPTURED = visibleSections({
  windowLook: false,
  background: false,
  permissions: false,
  imageGeneration: true,
}).filter(({ id }) => id !== 'frame');

test.use({ viewport: { width: 1280, height: 1100 } });

for (const { id: section, title } of CAPTURED) {
  test(`Settings, ${title}`, async ({ page }) => {
    await visit(page, `/settings/${section}`);

    const panel = page.getByRole('main');

    await expect(panel.getByRole('heading', { level: 1, name: title, exact: true })).toBeVisible();
    await expect(panel.locator('[aria-busy="true"]')).toHaveCount(0);
    await capturePart(panel, `one-dark-settings-${section}.png`, [
      panel.getByText(/visor-demo-/),
      panel.locator('input[value*="visor-demo-"]'),
      panel.getByLabel('Port', { exact: true }),
      panel.getByLabel('Browser address', { exact: true }),
    ]);
  });
}
