import type { Page } from '@playwright/test';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

// The typed name's letters and its caret, measured against the page.
const wordmark = (page: Page) =>
  page.locator('.login-name').evaluate((name) => {
    const letters = name.querySelector('.typed-letters')?.getBoundingClientRect();
    const caret = getComputedStyle(name, '::after');
    const { left, right } = name.getBoundingClientRect();

    return {
      lettersLeft: letters?.left ?? 0,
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

for (const width of [390, 1280])
  test(`at ${width} pixels, the typed name keeps its blinking caret and sits in the middle`, async ({
    page,
    openFixture,
  }) => {
    await openSignIn(page, openFixture, width);
    // Typing takes five letters; the caret then blinks on.
    await page.waitForTimeout(5 * 110 + 1000);

    const { left, right, page: pageWidth, caret } = await wordmark(page);

    expect(caret.display).toBe('inline-block');
    expect(caret.animation).toContain('typed-caret-blink');
    // Letters and caret make one block, centred to within a pixel.
    expect(Math.abs(left + right - pageWidth)).toBeLessThanOrEqual(2);

    // It blinks: lit and dark within one beat.
    const seen = new Set<string>();

    for (let step = 0; step < 6; step++) {
      seen.add((await wordmark(page)).caret.opacity);
      await page.waitForTimeout(150);
    }

    expect([...seen].sort()).toEqual(['0', '1']);
  });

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
