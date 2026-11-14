import type { Page } from '@playwright/test';
import type { SettingsSnapshot } from '@visor/shared/settings';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { settingsFixture } from '@/web/settings/fixtures.test-utils';

// What setup saves and where it goes is in Setup.test.tsx; these need a phone's layout.

const snapshot: SettingsSnapshot = {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, setupRerun: true },
  restartRequired: false,
};

// A rerun has reached every step, so the step list opens any of them; then the window narrows.
const openStep = async (page: Page, openFixture: OpenFixture, title: string) => {
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/settings' ? Response.json(snapshot) : undefined,
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await openFixture(new URL('./SetupPage.fixture.tsx', import.meta.url));
  await page.locator('.setup-steps button').filter({ hasText: title }).click();
  await page.setViewportSize({ width: 390, height: 844 });
};

const box = async (page: Page, selector: string) => {
  const found = await page.locator(selector).first().boundingBox();

  if (!found) throw new Error(`${selector} isn't on screen.`);

  return found;
};

test('on a phone, Ready has Edit buttons a finger can hit and a one-line step count', async ({
  page,
  openFixture,
}) => {
  await openStep(page, openFixture, 'Ready');
  await expect(page.getByRole('button', { name: 'Edit You' })).toBeVisible();
  // The rows slide in, and a box measured mid-slide is a fraction short.
  await page.evaluate(async () => {
    await Promise.all(document.getAnimations().map(({ finished }) => finished));
  });

  for (const edit of await page.locator('.setup-summary-row > .text-button').all()) {
    const size = await edit.boundingBox();

    expect(Math.round(size?.width ?? 0)).toBeGreaterThanOrEqual(44);
    expect(Math.round(size?.height ?? 0)).toBeGreaterThanOrEqual(44);
  }

  const count = page.locator('.setup-count');

  await expect(count).toHaveText('Step 8 of 8');

  const lineHeight = await count.evaluate((node) => parseFloat(getComputedStyle(node).lineHeight));

  expect((await box(page, '.setup-count')).height).toBeLessThan(lineHeight * 1.5);
});

test('on a phone, a project row shows its whole path rather than cutting the folder off', async ({
  page,
  openFixture,
}) => {
  await openStep(page, openFixture, 'Work');

  const detail = page.locator('.repository-detail').first();

  await expect(detail).toContainText('chambers');
  expect(await detail.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
