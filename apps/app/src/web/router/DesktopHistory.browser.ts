import { expect, test } from '@visor/testing/browser.fixture';

// Stays in Chrome: it needs the window's own history across a full page load, and real wheels.

test('a two-finger swipe goes back past a full page load, like switching instances', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./DesktopHistory.fixture.tsx', import.meta.url), {
    path: '/',
    search: '?from=first',
    styles: false,
  });
  await expect(page.locator('main')).toBeAttached();
  await page.evaluate(() => location.assign('/?from=second'));
  await page.waitForURL('/?from=second');
  await expect(page.locator('main')).toBeAttached();
  await page.mouse.move(200, 200);

  // Not awaited: the event that goes back starts a load, and Chrome never answers it.
  for (let step = 0; step < 12; step++) void page.mouse.wheel(-40, 0).catch(() => undefined);

  await expect(page).toHaveURL('/?from=first');
});
