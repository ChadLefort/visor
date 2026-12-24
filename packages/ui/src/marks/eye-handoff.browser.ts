import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

const FIXTURE = new URL('./eye-handoff.fixture.tsx', import.meta.url);

const middleOf = (page: Page, eye: string) =>
  page.locator(eye).evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();

    return { x: Math.round(x + width / 2), y: Math.round(y + height / 2), width };
  });

test("Home's eye waits where the start page's is, then moves to its own place", async ({
  page,
  openFixture,
}) => {
  await openFixture(FIXTURE);

  const start = await middleOf(page, '.still-eye');

  await page.getByRole('button', { name: 'Home is ready' }).click();
  await expect(page.locator('.home-eye .dither-eye')).toBeAttached();
  await page.waitForTimeout(600);
  expect(await middleOf(page, '.home-eye .dither-eye')).toEqual(start);

  await page.getByRole('button', { name: 'Uncover' }).click({ force: true });

  const home = await middleOf(page, '.home');

  await expect.poll(() => middleOf(page, '.home-eye .dither-eye')).toMatchObject({ y: home.y });
});

test('with reduced motion the eye is at home at once', async ({ page, openFixture }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openFixture(FIXTURE);
  await page.getByRole('button', { name: 'Home is ready' }).click();

  const { x, y } = await middleOf(page, '.home');

  expect(await middleOf(page, '.home-eye .dither-eye')).toMatchObject({ x, y });
});
