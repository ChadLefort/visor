import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { openSettingsLayout } from '../settings-layout.fixture';
import { storage } from './storage.fixture';

test('the bar gives each part its share, and the rows fit a phone', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, async (request) =>
    new URL(request.url).pathname === '/api/storage' ? Response.json(storage) : undefined,
  );
  await openSettingsLayout(page, openFixture, 'storage', 1280, 1000);

  const bar = page.getByRole('img', { name: /Archived chats, 200 MB, 40%/ });

  await expect(bar).toBeVisible();

  const widths = await bar
    .locator('.storage-part')
    .evaluateAll((parts) => parts.map((part) => part.getBoundingClientRect().width));

  expect((widths[0] ?? 0) / (widths[1] ?? 1)).toBeCloseTo(2, 1);

  await page.setViewportSize({ width: 390, height: 844 });

  const row = page.getByRole('listitem').filter({ hasText: 'Record the launch clips' });

  const [card, size] = await Promise.all([
    row.boundingBox(),
    row.getByText('129 MB').boundingBox(),
  ]);

  expect(card && size && card.x + card.width - (size.x + size.width)).toBeLessThan(24);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
});
