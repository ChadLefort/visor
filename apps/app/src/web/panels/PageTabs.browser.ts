import type { Locator } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

test.use({ viewport: { width: 390, height: 844 }, isMobile: true });

// The tab sits wholly inside the strip, which scrolls sideways on a phone.
const inStrip = (tab: Locator) =>
  tab.evaluate((element) => {
    const strip = element.closest('nav')?.getBoundingClientRect();
    const box = element.getBoundingClientRect();

    return Boolean(strip && box.left >= strip.left - 1 && box.right <= strip.right + 1);
  });

test('a phone scrolls the current tab into its strip on open and on change', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./PageTabs.fixture.tsx', import.meta.url));

  const tabs = page.getByRole('navigation', { name: 'Fixture lists' }).getByRole('link');

  await expect(tabs.last()).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => inStrip(tabs.last())).toBe(true);
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await page.evaluate(() => {
    const strip = document.querySelector('nav');

    if (strip) strip.scrollLeft = strip.scrollWidth;
  });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  await expect(tabs.first()).toHaveAttribute('aria-current', 'page');
  await expect.poll(() => inStrip(tabs.first())).toBe(true);
});
