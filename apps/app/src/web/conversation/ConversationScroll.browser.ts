import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

// Stays in a browser: it checks the timeline's scroll position as content grows, folds and the
// reader scrolls.

const viewport = (page: Page) => page.locator('#viewport');

const atBottom = (page: Page) =>
  expect
    .poll(() =>
      viewport(page).evaluate((view) => view.scrollHeight - view.scrollTop - view.clientHeight < 2),
    )
    .toBe(true);

const scrollTop = (page: Page) => viewport(page).evaluate((view) => view.scrollTop);

const scrollHeight = (page: Page) => viewport(page).evaluate((view) => view.scrollHeight);

// Streams more output and waits for it to land, where the reader's place should hold.
const growWhileReading = async (page: Page) => {
  const before = await scrollHeight(page);

  await page.locator('#grow').click();
  await expect.poll(() => scrollHeight(page)).toBe(before + 800);
};

// A touch drag, a short wheel or an arrow key while output streams. Each is the scroll's own event,
// sent in the same frame as the scroll it comes with.
const READING_STARTS = ['touch', 'wheel', 'arrow'] as const;

const readEarlier = (page: Page, start: (typeof READING_STARTS)[number]) =>
  viewport(page).evaluate(async (view, how) => {
    if (how === 'touch') {
      const touch = (y: number) =>
        new Touch({ identifier: 1, target: view, clientX: 100, clientY: y });

      view.dispatchEvent(new TouchEvent('touchstart', { touches: [touch(100)], bubbles: true }));
      view.dispatchEvent(new TouchEvent('touchmove', { touches: [touch(148)], bubbles: true }));
    }

    if (how === 'wheel')
      view.dispatchEvent(new WheelEvent('wheel', { deltaY: -48, bubbles: true }));

    if (how === 'arrow')
      view.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));

    view.scrollTop -= 48;
    await new Promise((resolve) => requestAnimationFrame(resolve));
    document.querySelector<HTMLElement>('#grow')?.click();

    return view.scrollTop;
  }, start);

for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 740 }, isMobile: width < 760 });

    test(`conversation follows growing and folding tool activity without overriding reading at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await openFixture(new URL('./ConversationScroll.fixture.tsx', import.meta.url), {
        styles: false,
      });
      await atBottom(page);
      // A fold clamps the view to the bottom, then output grows, all before the next frame.
      await viewport(page).evaluate(async (view) => {
        document.querySelector<HTMLElement>('#shrink')?.click();
        await Promise.resolve();
        void view.scrollTop;
        document.querySelector<HTMLElement>('#grow')?.click();
      });
      await atBottom(page);
      await page.locator('#shrink').click();
      await atBottom(page);
      await page.locator('#grow').click();
      await atBottom(page);
      await expect(page.locator('output')).toHaveText('Following');

      for (const start of READING_STARTS) {
        const held = await readEarlier(page, start);

        await expect(page.locator('output')).toHaveText('Reading earlier');
        await growWhileReading(page);
        expect(await scrollTop(page)).toBe(held);
        await page.locator('#latest').click();
        await atBottom(page);
      }

      await viewport(page).evaluate((view) => {
        view.dispatchEvent(new WheelEvent('wheel', { deltaY: -500, bubbles: true }));
        view.scrollTop = 400;
      });
      await expect(page.locator('output')).toHaveText('Reading earlier');
      await growWhileReading(page);
      expect(await scrollTop(page)).toBe(400);
      await page.locator('#latest').click();
      await atBottom(page);
      await page.locator('#grow').click();
      await atBottom(page);
    });
  });
}
