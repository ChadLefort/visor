import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

// Stays in Chrome: it proves the visual viewport's sizes and the page's real scroll positions.

test.use({ viewport: { width: 390, height: 844 } });

const settle = (page: Page) =>
  page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );

const openViewport = async (page: Page, openFixture: OpenFixture, scrollingPage = false) => {
  const answers: unknown[] = [];

  await fakeBackend(page, async (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/tickets/TEST-1/messages' && request.method === 'POST') {
      answers.push(await request.json());

      return Response.json({});
    }

    return undefined;
  });
  await openFixture(new URL('./VisualViewport.fixture.tsx', import.meta.url), {
    search: scrollingPage ? '?page' : '',
  });
  await expect(page.locator('input:not(:disabled)').first()).toBeAttached();
  await settle(page);

  // Chromium has no iOS keyboard pan. Model its separate visual offset and extra root scroll range.
  await page.evaluate((scrollingPage) => {
    const viewport = window.visualViewport;

    if (!viewport) throw new Error('No visual viewport.');

    Object.defineProperties(viewport, {
      height: { configurable: true, writable: true, value: 844 },
      offsetTop: { configurable: true, writable: true, value: 0 },
      scale: { configurable: true, writable: true, value: 1 },
    });

    const scrollTo = window.scrollTo;

    Object.assign(window, {
      scrollTo: (...args: unknown[]) => {
        Object.assign(viewport, { offsetTop: 0 });
        Reflect.apply(scrollTo, window, args);
      },
    });

    if (!scrollingPage) document.documentElement.style.paddingBottom = '240px';
  }, scrollingPage);

  return answers;
};

const viewport = async (page: Page, height: number, offsetTop = 0, scrollY = 0, scale = 1) => {
  await page.evaluate(
    ({ height, offsetTop, scrollY, scale }) => {
      const visual = window.visualViewport;

      if (!visual) throw new Error('No visual viewport.');

      Object.assign(visual, { height, scale });
      window.scrollTo(0, scrollY);
      Object.assign(visual, { offsetTop });
      visual.dispatchEvent(new Event('resize'));
    },
    { height, offsetTop, scrollY, scale },
  );
  await settle(page);
};

const assertAligned = async (page: Page, height: number) => {
  expect(
    await page.evaluate(() => {
      const shell = document.querySelector('.app-shell')?.getBoundingClientRect();
      const offsetTop = window.visualViewport?.offsetTop ?? Number.NaN;

      return {
        top: (shell?.top ?? Number.NaN) - offsetTop,
        bottom: (shell?.bottom ?? Number.NaN) - offsetTop,
        scrollY,
      };
    }),
  ).toEqual({ top: 0, bottom: height, scrollY: 0 });
  expect(await timeline(page).evaluate((element) => element.scrollTop)).toBe(600);
};

const timeline = (page: Page) => page.locator('.timeline');

const scrollTimeline = (page: Page) =>
  timeline(page).evaluate((element) => {
    element.scrollTop = 600;
  });

const keyboardShown = (page: Page) =>
  page.evaluate(() => document.documentElement.hasAttribute('data-keyboard'));

test('realigns the fitted shell after answering and dismissing the keyboard, without moving the timeline', async ({
  page,
  openFixture,
}) => {
  const answers = await openViewport(page, openFixture);

  await scrollTimeline(page);
  await page.locator('.question-custom input').focus();
  await page.keyboard.insertText('Continue with the plan');
  await viewport(page, 360, 120, 90);
  await assertAligned(page, 360);
  await page.keyboard.press('Enter');
  await expect(page.locator('input[aria-label="Reply"]')).toBeAttached();
  expect(answers).toEqual([
    { content: 'Continue with the plan', requestId: expect.any(String), images: [] },
  ]);
  // iOS may finish panning after the focused question field has been removed.
  await viewport(page, 844, 120, 90);
  await assertAligned(page, 844);
  expect(await keyboardShown(page)).toBe(false);
});

test('corrects document-only scroll even without a keyboard or a visual viewport scroll event', async ({
  page,
  openFixture,
}) => {
  await openViewport(page, openFixture);
  await scrollTimeline(page);
  await page.evaluate(() => window.scrollTo(0, 180));
  await settle(page);
  await assertAligned(page, 844);
  await viewport(page, 844, 180);
  await assertAligned(page, 844);
});

test('leaves pinch zoom sizing and panning alone', async ({ page, openFixture }) => {
  await openViewport(page, openFixture);
  await viewport(page, 422, 80, 90, 2);
  expect(
    await page.evaluate(() => ({
      height: document.querySelector('.app-shell')?.clientHeight,
      offset: window.visualViewport?.offsetTop,
      scrollY,
      keyboard: document.documentElement.hasAttribute('data-keyboard'),
    })),
  ).toEqual({ height: 844, offset: 80, scrollY: 90, keyboard: false });
});

test('preserves scrolling and restored positions on a document that is taller than the screen', async ({
  page,
  openFixture,
}) => {
  await openViewport(page, openFixture, true);
  await viewport(page, 360, 80, 500);
  expect(await page.evaluate(() => scrollY)).toBe(500);
  await viewport(page, 844, 0, 500);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await settle(page);
  expect(await page.evaluate(() => scrollY)).toBe(500);
});
