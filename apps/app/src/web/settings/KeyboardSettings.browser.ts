import type { Page } from '@playwright/test';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import { KEY_GROUPS } from '@visor/shared/navigation/keybindings';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

import { settingsFixture } from './fixtures.test-utils';

const open = async (page: Page, openFixture: OpenFixture, theme: string) => {
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/settings'
      ? Response.json({ ...settingsFixture, restartRequired: false })
      : undefined,
  );
  await fakeBackend(page, () => Response.json({ theme, custom: [] }), '**/fixture-appearance');
  await openFixture(new URL('./Settings.fixture.tsx', import.meta.url), {
    search: '?at=/settings/keyboard&layout',
  });
  await expect(page.locator('.keybind-row').nth(50)).toBeAttached();
};

const background = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => getComputedStyle(element).backgroundColor);

const lightness = (color: string) =>
  (color.match(/\d+/g) ?? []).slice(0, 3).reduce((sum, channel) => sum + Number(channel), 0);

const seeThrough = (page: Page) => page.evaluate(`changeWindowLook({ opacity: 0.5, blur: 20 })`);

const THEMES = [
  ['dark', DEFAULT_APPEARANCE.theme],
  ['light', 'github-light'],
] as const;

const pinned = async (page: Page) => {
  const index = await page.evaluate(() => {
    const bar = document.querySelector('.settings-keyboard .settings-panel-toolbar');
    const bottom = bar?.getBoundingClientRect().bottom ?? 0;
    const headings = [...document.querySelectorAll('.keybind-group h3')];

    return headings.findIndex((heading) => {
      const { top } = heading.getBoundingClientRect();

      return top >= bottom - 2 && top <= bottom + 1;
    });
  });

  expect(index).toBeGreaterThanOrEqual(0);

  return page.locator('.keybind-group h3').nth(index);
};

// The bar and pinned heading meet with no gap, and the toolbar's opaque veil covers WebKit lag.
const expectFlush = async (page: Page) => {
  const heading = await pinned(page);
  const bar = page.locator('.settings-keyboard .settings-panel-toolbar');
  const [barBox, headingBox] = await Promise.all([bar.boundingBox(), heading.boundingBox()]);

  if (!barBox || !headingBox) throw new Error('The bar or heading has no box.');

  const barBottom = barBox.y + barBox.height;

  expect(headingBox.y - barBottom).toBeGreaterThanOrEqual(-1.5);
  expect(headingBox.y - barBottom).toBeLessThanOrEqual(0.5);
  expect(
    await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.closest('h3, .keybind-row')?.tagName,
      [barBox.x + barBox.width / 2, barBottom + 1],
    ),
  ).toBe('H3');
  expect(
    await bar.evaluate((element) => {
      const veil = getComputedStyle(element, '::after');

      return { height: veil.height, borderTopWidth: veil.borderTopWidth };
    }),
  ).toEqual({ height: '7px', borderTopWidth: '1px' });

  return { heading, bar: barBox, headingBox };
};

const scrollKeys = (page: Page, by: number) =>
  page.evaluate(async (distance) => {
    let scroller = document.querySelector('.keybind-groups');

    while (scroller && scroller.scrollHeight <= scroller.clientHeight + 1) {
      scroller = scroller.parentElement;
    }

    const target = scroller ?? document.scrollingElement;

    if (!target) return;

    const room =
      distance > 0
        ? target.scrollHeight - target.clientHeight - target.scrollTop
        : target.scrollTop;

    const ended = new Promise((resolve) => {
      (target === document.scrollingElement ? document : target).addEventListener(
        'scrollend',
        resolve,
        { once: true },
      );
    });

    target.scrollBy(0, distance);

    if (room > 0) await ended;

    await new Promise((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(resolve));
    });
  }, by);

// oxlint-disable-next-line visor/comments -- sticky heading pinning depends on scroll depth
// Lands well inside the long Vim group, so a heading pins whatever the rows above it add up to.
const scrollIntoGroup = async (page: Page) => {
  const [bar, heading] = await Promise.all([
    page.locator('.settings-keyboard .settings-panel-toolbar').boundingBox(),
    page
      .getByRole('heading', { level: 3, name: KEY_GROUPS.navigation.label, exact: true })
      .boundingBox(),
  ]);

  if (!bar || !heading) throw new Error('The bar or Vim heading has no box.');

  await scrollKeys(page, heading.y - (bar.y + bar.height) + 200);
};

for (const [scheme, theme] of THEMES) {
  test(`the group heading a row scrolls under is the card's solid color, ${scheme}`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, theme);
    await expect
      .poll(
        async () => lightness(await background(page, '.settings-keyboard .settings-panel')) > 382,
      )
      .toBe(scheme === 'light');

    const card = await background(page, '.settings-keyboard .settings-panel');

    expect(card).toMatch(/^rgb\(/);

    await seeThrough(page);
    await expect(page.locator('html')).toHaveAttribute('data-window-translucent', '');

    await scrollKeys(page, 400);

    const { heading } = await expectFlush(page);

    expect(await heading.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(
      card,
    );
    expect(await background(page, '.settings-keyboard .settings-panel')).not.toBe(card);
  });
}

for (const [name, width, height] of [
  ['desktop', 1280, 900],
  ['900', 900, 1020],
  ['phone', 390, 844],
] as const) {
  test(`at ${name} width the heading pins flush under the bar, and a focused row stops clear of both`, async ({
    page,
    openFixture,
  }) => {
    await page.setViewportSize({ width, height });
    await open(page, openFixture, DEFAULT_APPEARANCE.theme);

    await scrollIntoGroup(page);

    const { headingBox } = await expectFlush(page);

    const next = page.locator('.keybind-row').nth(31).locator('button').first();

    await next.focus();
    await scrollKeys(page, 600);
    await page.keyboard.press('Shift+Tab');
    await expect(page.locator('.keybind-row').nth(30).locator(':focus')).toHaveCount(1);

    const rowBox = await page.locator('.keybind-row').nth(30).boundingBox();

    expect(rowBox?.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height - 1);

    // With Vim on, k up from the top row brings the row above out from under the heading, and
    // Ctrl+K reaches the bar. A phone's rows take neither yet, with or without the pinned bar.
    if (name === 'phone') return;

    await page.evaluate('setVimMode(true)');
    await scrollKeys(page, 600);
    await page.locator('.keybind-row').nth(31).focus();
    await page.keyboard.press('k');
    await expect
      .poll(() =>
        page
          .locator('.keybind-row')
          .nth(30)
          .evaluate((row) => row.matches(':focus-within')),
      )
      .toBe(true);

    const above = await page.locator('.keybind-row').nth(30).boundingBox();

    expect(above?.y).toBeGreaterThanOrEqual(headingBox.y + headingBox.height - 1);
    await page.keyboard.press('Control+k');
    await expect(page.locator('.settings-panel-toolbar :focus')).toHaveCount(1);
  });
}

test.describe('on a phone width', () => {
  test.use({ viewport: { width: 600, height: 800 } });

  for (const [scheme, theme] of THEMES) {
    test(`the page's sticky title is solid, ${scheme}`, async ({ page, openFixture }) => {
      await open(page, openFixture, theme);

      const solid = await background(page, '.settings-page-header');

      await seeThrough(page);
      await page.mouse.wheel(0, 600);
      await expect(page.locator('.settings-page-header')).toBeInViewport();

      expect(solid).toMatch(/^rgb\(/);
      expect(await background(page, '.settings-page-header')).toBe(solid);
    });
  }
});
