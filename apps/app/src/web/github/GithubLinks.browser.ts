import { expect, test } from '@visor/testing/browser/browser.fixture';

for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile: width < 760 });

    test(`GitHub resource links and their menu fit the page at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await openFixture(new URL('./GithubResourceLinks.fixture.tsx', import.meta.url));
      await expect(page.locator('#github a').first()).toBeAttached();
      await page.locator('#menu button').focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.resource-menu [role=menuitem]')).toHaveCount(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });
  });
}
