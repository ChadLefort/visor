import type { Page } from '@playwright/test';
import { HOME_EYE } from '@visor/shared/layout/desktop-layout';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { sidebarRoutesBackend } from '~/web/shell/sidebar-routes-backend.fixture';

const FIXTURE = new URL('../dashboard/Workspace.fixture.tsx', import.meta.url);

const answers = (query?: string) =>
  sidebarRoutesBackend(query, { held: Promise.resolve() }).handleRequest;

const boxOf = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const { left, right, width, height } = element.getBoundingClientRect();

    return { left, right, width, height };
  });

test('the dots reach from edge to edge of a big window, behind every page', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, answers());
  await page.setViewportSize({ width: 2560, height: 1440 });
  await openFixture(FIXTURE, { search: '?at=/work' });
  await expect(page.locator('.window-dots')).toBeAttached();

  await expect
    .poll(async () => {
      const { left, right, height } = await boxOf(page, '.window-dots');

      return left <= 0 && right >= 2560 && height >= 1440;
    })
    .toBe(true);
});

for (const [background, query, layers] of [
  ['dots', '', 1],
  ['plain', '?plain', 0],
] as const) {
  test(`Home with the ${background} background has ${layers} dot ${layers === 1 ? 'layer' : 'layers'} and its eye`, async ({
    page,
    openFixture,
  }) => {
    await fakeBackend(page, answers(query));
    await page.setViewportSize({ width: 1280, height: 800 });
    await openFixture(FIXTURE, { search: '?at=/chat' });
    await expect(page.locator('.desktop-ticket-sidebar .sidebar-work-list')).toBeVisible();
    await expect(page.locator('.new-chat-mark .dither-eye')).toBeVisible();
    await expect(page.locator('[aria-busy="true"], .bone')).toHaveCount(0);
    await expect(page.locator('.window-dots').filter({ visible: true })).toHaveCount(layers);
  });
}

for (const [size, width, height, least, most] of [
  ['phone', 390, 844, HOME_EYE.least, HOME_EYE.small],
  ['big', 2560, 1440, HOME_EYE.most - 4, HOME_EYE.most],
] as const) {
  test(`the eye on Home fits a ${size} window`, async ({ page, openFixture }) => {
    await fakeBackend(page, answers());
    await page.setViewportSize({ width, height });
    await openFixture(FIXTURE, { search: '?at=/chat' });
    await expect(page.locator('.new-chat-mark .dither-eye')).toBeVisible();

    const eye = await boxOf(page, '.new-chat-mark .dither-eye');

    expect(eye.width).toBeGreaterThanOrEqual(least);
    expect(eye.width).toBeLessThanOrEqual(most);
    expect(eye.width).toBe(eye.height);
  });
}
