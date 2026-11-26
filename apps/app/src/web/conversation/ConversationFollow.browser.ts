import type { Page } from '@playwright/test';
import { expect, scrollEnd, test } from '@visor/testing/browser.fixture';

// The transcript's own scroll position as content arrives, in a real browser with its scroll
// anchoring, as a long chat's latest page lets its oldest messages go.

const view = (page: Page) => page.locator('#viewport');

const fromBottom = (page: Page) =>
  view(page).evaluate((element) => element.scrollHeight - element.scrollTop - element.clientHeight);

const topOf = (page: Page, text: string) =>
  page.getByText(text, { exact: true }).evaluate((element) => element.getBoundingClientRect().top);

// Lets the frame after a change lay out, scroll and run its resize observers.
const nextFrames = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

const pinned = async (page: Page) => {
  await expect.poll(() => fromBottom(page)).toBeLessThan(2);
  await expect(page.locator('output')).toHaveText('Following');
  await expect(page.getByRole('button', { name: 'Jump to latest' })).toHaveCount(0);
};

const press = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();

// More output streams in below, and lands.
const stream = async (page: Page) => {
  await press(page, 'Stream output');
  await expect(page.getByText('Messages and tool activity')).toBeAttached();
  await nextFrames(page);
};

// Notes whether "Jump to latest" shows at any moment, however briefly.
const watchJump = (page: Page) =>
  page.evaluate(() => {
    new MutationObserver(() => {
      if (document.querySelector('#latest')) document.body.dataset.jumpShown = '';
    }).observe(document.body, { subtree: true, childList: true });
  });

const jumpShown = (page: Page) => page.evaluate(() => 'jumpShown' in document.body.dataset);

for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 740 } });

    test.beforeEach(async ({ page, openFixture }) => {
      await openFixture(new URL('./ConversationScroll.fixture.tsx', import.meta.url), {
        search: '?stream=0',
        styles: false,
      });
      await pinned(page);
    });

    test('stays pinned while a tool batch grows and the oldest message leaves', async ({
      page,
    }) => {
      for (const count of [4, 5, 6]) {
        await press(page, 'Run command');
        await expect(page.locator('#batch p')).toHaveText(`Ran ${count} commands`);
        await nextFrames(page);
        await pinned(page);
      }
    });

    test('stays pinned as a new message starts below the batch', async ({ page }) => {
      await press(page, 'Run command');
      await press(page, 'Start reply');
      await expect(page.getByText('Visor reply 1')).toBeAttached();
      await nextFrames(page);
      await pinned(page);
      await press(page, 'Stream output');
      await expect(page.getByText('Messages and tool activity')).toBeAttached();
      await nextFrames(page);
      await pinned(page);
    });

    test('stays pinned as an image above loads late', async ({ page }) => {
      await press(page, 'Load image');
      await expect(page.locator('article').first()).toHaveCSS('height', '360px');
      await nextFrames(page);
      await pinned(page);
      await press(page, 'Run command');
      await expect(page.locator('#batch p')).toHaveText('Ran 4 commands');
      await nextFrames(page);
      await pinned(page);
    });

    test('scrolling up stops following until Jump to latest', async ({ page }) => {
      const box = await view(page).boundingBox();

      if (!box) throw new Error('The transcript has no box');

      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);

      // The wheel scrolls smoothly for a while after it's sent, so what's read waits for it to stop.
      const scrolled = await scrollEnd(view(page));

      await page.mouse.wheel(0, -300);
      await expect(page.locator('output')).toHaveText('Reading earlier');
      await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
      await scrolled();

      const reading = await page.evaluate(() => {
        const top = document.querySelector('#viewport')!.getBoundingClientRect().top;

        const shown = [...document.querySelectorAll('#viewport article')].find(
          (article) => article.getBoundingClientRect().top >= top,
        );

        return shown?.textContent ?? '';
      });

      const held = await topOf(page, reading);

      await press(page, 'Run command');
      await press(page, 'Start reply');
      await expect(page.getByText('Visor reply 1')).toBeAttached();
      await nextFrames(page);
      expect(await fromBottom(page)).toBeGreaterThan(100);
      await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
      // What the owner reads stays put as the oldest messages leave above it.
      expect(await topOf(page, reading)).toBe(held);

      await press(page, 'Jump to latest');
      await pinned(page);
      await press(page, 'Run command');
      await expect(page.locator('#batch p')).toHaveText('Ran 5 commands');
      await nextFrames(page);
      await pinned(page);
    });

    test('scrolling a tool output up leaves the transcript following', async ({ page }) => {
      await page.locator('#log').hover();

      const scrolled = await scrollEnd(page.locator('#log'));

      await page.mouse.wheel(0, -40);
      await scrolled();
      await stream(page);
      await pinned(page);
    });

    test('a sideways swipe over wide code leaves the transcript following', async ({ page }) => {
      await page.locator('#code').hover();

      const scrolled = await scrollEnd(page.locator('#code'));

      await page.mouse.wheel(80, -20);
      await scrolled();
      await stream(page);
      await pinned(page);
    });

    test('closing earlier output keeps following; opening it holds it in view', async ({
      page,
    }) => {
      await page.getByText('Earlier output').click();
      await expect(page.locator('#earlier')).not.toHaveAttribute('open');
      await nextFrames(page);
      await stream(page);
      await pinned(page);

      await page.getByText('Earlier output').click();
      await expect(page.locator('#earlier')).toHaveAttribute('open');
      await press(page, 'Run command');
      await expect(page.locator('#batch p')).toHaveText('Ran 4 commands');
      await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
    });

    test("a trackpad's nudge up as its fingers lift keeps following", async ({ page }) => {
      await watchJump(page);
      // Text left selected after a copy changes nothing.
      await page
        .getByText('Message 3', { exact: true })
        .evaluate((message) => getSelection()?.selectAllChildren(message));
      await view(page).hover();
      await page.mouse.wheel(0, 40);
      await page.mouse.wheel(0, -2);
      await nextFrames(page);
      await stream(page);
      await pinned(page);
      expect(await jumpShown(page)).toBe(false);
    });

    test('nudges up, each pinned back, never add up to reading earlier', async ({ page }) => {
      await watchJump(page);
      await view(page).hover();

      // Six of them, each long enough after the last to be a gesture of its own.
      for (const _ of Array.from({ length: 6 })) {
        const before = await page.evaluate(() => performance.now());

        await page.mouse.wheel(0, -2);
        await page.waitForFunction((started) => {
          const element = document.querySelector('#viewport');

          if (!element) return false;

          return (
            element.scrollHeight - element.scrollTop - element.clientHeight < 2 &&
            performance.now() - started >= 350
          );
        }, before);
      }

      await stream(page);
      await pinned(page);
      expect(await jumpShown(page)).toBe(false);
    });

    test('a reply swapped for its like at the same height keeps following', async ({ page }) => {
      await watchJump(page);
      await press(page, 'Settle reply');
      await expect(page.getByText('Message 0', { exact: true })).toBeAttached();
      await nextFrames(page);
      await pinned(page);
      await stream(page);
      await pinned(page);
      expect(await jumpShown(page)).toBe(false);
    });

    test('tabbing to a link in an earlier message stops following and keeps it in view', async ({
      page,
    }) => {
      const link = page.getByRole('link', { name: 'Earlier link' });

      await view(page).focus();
      await page.keyboard.press('Tab');
      await expect(link).toBeFocused();
      await expect(link).toBeInViewport();
      await stream(page);
      await expect(link).toBeInViewport();
      await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
    });

    test('finding text in an earlier message keeps the match in view', async ({ page }) => {
      // As the browser's find moves to a match: a scroll, with no event, selection or focus.
      await page
        .getByText('Message 3', { exact: true })
        .evaluate((match) => match.scrollIntoView());
      await nextFrames(page);
      await stream(page);
      await expect(page.getByText('Message 3', { exact: true })).toBeInViewport();
      await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
    });

    // Each sends its own event, then scrolls the transcript up as it would, while more output lands
    // in the same frame, before the scroll is seen.
    for (const [name, gesture] of [
      ['a wheel a line at a time', 'lines'],
      ['a wheel a page at a time', 'pages'],
      ['a finger swiping up to the end and back down', 'swipe'],
    ] as const)
      test(`${name} stops following`, async ({ page }) => {
        await view(page).evaluate((element, how) => {
          const touch = (y: number) =>
            new Touch({ identifier: 1, target: element, clientX: 100, clientY: y });

          if (how === 'swipe') {
            element.dispatchEvent(
              new TouchEvent('touchstart', { touches: [touch(300)], bubbles: true }),
            );
            element.dispatchEvent(
              new TouchEvent('touchmove', { touches: [touch(200)], bubbles: true }),
            );
            element.dispatchEvent(
              new TouchEvent('touchmove', { touches: [touch(260)], bubbles: true }),
            );
          } else
            element.dispatchEvent(
              new WheelEvent('wheel', {
                deltaY: -1,
                deltaMode: how === 'lines' ? WheelEvent.DOM_DELTA_LINE : WheelEvent.DOM_DELTA_PAGE,
                bubbles: true,
              }),
            );

          element.scrollTop -= 60;
          document.querySelector<HTMLElement>('#grow')?.click();
        }, gesture);
        await expect(page.getByText('Messages and tool activity')).toBeAttached();
        await nextFrames(page);
        await expect(page.locator('output')).toHaveText('Reading earlier');
        await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
      });

    test('keyboard scrolling up stops following', async ({ page }) => {
      await view(page).focus();

      const scrolled = await scrollEnd(view(page));

      await page.keyboard.press('PageUp');
      await expect(page.locator('output')).toHaveText('Reading earlier');
      await scrolled();
      await press(page, 'Run command');
      await expect(page.locator('#batch p')).toHaveText('Ran 4 commands');
      await nextFrames(page);
      await expect(page.getByRole('button', { name: 'Jump to latest' })).toBeVisible();
      expect(await fromBottom(page)).toBeGreaterThan(100);
    });
  });
}
