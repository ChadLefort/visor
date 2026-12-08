import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

const wordmark = (page: Page) =>
  page.locator('.login-name').evaluate((name) => {
    const caret = getComputedStyle(name, '::after');
    const { left, right } = name.getBoundingClientRect();

    return {
      left,
      right,
      page: document.documentElement.clientWidth,
      caret: { display: caret.display, opacity: caret.opacity, animation: caret.animationName },
    };
  });

const openSignIn = async (page: Page, openFixture: OpenFixture, width: number) => {
  await page.setViewportSize({ width, height: 844 });
  await openFixture(new URL('./Login.fixture.tsx', import.meta.url));
  await expect(page.locator('.login-name')).toHaveText('Visor');
};

for (const width of [390, 1280]) {
  test(`at ${width} pixels, the typed name keeps its blinking caret and sits in the middle`, async ({
    page,
    openFixture,
  }) => {
    await openSignIn(page, openFixture, width);

    const { left, right, page: pageWidth, caret } = await wordmark(page);

    expect(caret.display).toBe('inline-block');
    expect(caret.animation).toContain('typed-caret-blink');
    expect(Math.abs(left + right - pageWidth)).toBeLessThanOrEqual(2);
  });
}

test.describe('with reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('the caret holds still beside the name, which stays in the middle', async ({
    page,
    openFixture,
  }) => {
    await openSignIn(page, openFixture, 390);

    const { left, right, page: pageWidth, caret } = await wordmark(page);

    expect(caret).toEqual({ display: 'inline-block', opacity: '1', animation: 'none' });
    expect(Math.abs(left + right - pageWidth)).toBeLessThanOrEqual(2);
  });
});
