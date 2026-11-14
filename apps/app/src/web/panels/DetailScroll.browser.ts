// It proves where detail pages scroll and what keeps focus, on phones and desktop, around
// CodeMirror's comment box.
import type { Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';
import * as z from 'zod';

import { scrollIssue, scrollPull } from './detail-scroll-data.fixture';

const until = (page: Page, expression: string) =>
  expect.poll(() => page.evaluate(expression)).toBe(true);

const frames = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

const SavedSchema = z.object({ state: z.object({ vim: z.boolean() }) });

const savedVim = async (page: Page) => {
  const saved = await page.evaluate(() => localStorage.getItem('visor:preferences:app'));

  return SavedSchema.parse(JSON.parse(saved ?? 'null')).state.vim;
};

const composer = '.feed-composer .cm-content';

const composerReady = (page: Page) =>
  expect(page.locator(`${composer}[contenteditable="true"]`)).toBeAttached();

const focusedLabel = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label'));

/**
 * Opens the fixture with the detail reads held until `release`, each one after the first with a
 * refreshed description.
 */
const open = async (page: Page, openFixture: OpenFixture, vim: boolean, width: number) => {
  const ready = Promise.withResolvers<void>();
  let detailReads = 0;

  await fakeBackend(page, async (request) => {
    const path = new URL(request.url).pathname;

    if (path === '/api/jira/issues/FIX-1' || path === '/api/github/pulls/fixture/scroll/1') {
      await ready.promise;

      const update = detailReads++ ? '\n\nRefreshed fixture description.' : '';

      return Response.json(
        path.includes('/jira/')
          ? { ...scrollIssue, description: scrollIssue.description + update }
          : { ...scrollPull, body: scrollPull.body + update },
      );
    }

    if (path.endsWith('/diff')) return Response.json({ patch: '' });

    return Response.json([]);
  });

  try {
    await openFixture(new URL('./DetailScroll.fixture.tsx', import.meta.url), {
      search: vim ? '?vim' : '',
    });
    await expect(page.locator('h1')).toHaveText('Local details');
  } catch (error) {
    ready.resolve();
    throw error;
  }

  return {
    // Detail pages scroll the document on desktop and main-content on phones.
    scroll:
      width > 760
        ? 'document.scrollingElement.scrollTop'
        : "document.querySelector('#main-content').scrollTop",
    release: () => ready.resolve(),
  };
};

for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 844 }, isMobile: width < 760 });

    for (const kind of ['issue', 'pull'] as const) {
      const path = kind === 'issue' ? '/jira/FIX-1' : '/github/fixture/scroll/pull/1';

      const reading = (page: Page) =>
        expect(
          page.locator(
            `[aria-label="Reading ${kind === 'issue' ? 'the issue' : 'the pull request'}"]`,
          ),
        ).toBeAttached();

      for (const vim of width < 760 ? [false, true] : [true]) {
        test(`${kind} opens at the top after delayed data, saved Vim ${vim ? 'on' : 'off'} at ${width}px`, async ({
          page,
          openFixture,
        }) => {
          const { scroll, release } = await open(page, openFixture, vim, width);

          try {
            await page.evaluate(`${scroll} = 500`);
            await page.evaluate(`window.detailRouter.navigate({ to: ${JSON.stringify(path)} })`);
            await reading(page);
            release();
            await composerReady(page);

            if (vim && width > 760) await until(page, 'window.commentInserting()');

            await frames(page);
            expect(
              await page.evaluate(
                `({ scroll: ${scroll}, focus: document.activeElement?.className, window: scrollY })`,
              ),
            ).toEqual({ scroll: 0, focus: '', window: 0 });
            expect(await savedVim(page)).toBe(vim);

            if (width < 760) {
              expect(await page.evaluate('window.commentInserting()')).toBe(false);
              await expect(page.locator('.feed-composer [data-vim]')).toHaveCount(0);
              await page.locator(composer).focus();
              await page.keyboard.press('Escape');
              await page.keyboard.type('hjkl');
              await expect(page.locator(composer)).toHaveText('hjkl');
            }
          } finally {
            release();
          }
        });
      }

      test(`${kind} preserves reading and focus during Vim loading, refresh and Back at ${width}px`, async ({
        page,
        openFixture,
      }) => {
        const { scroll, release } = await open(page, openFixture, false, width);
        const scrollTop = () => page.evaluate(scroll);
        const keptFocus = () => expect.poll(() => focusedLabel(page)).toBe('Keep my focus');

        try {
          await page.evaluate(`window.detailRouter.navigate({ to: ${JSON.stringify(path)} })`);
          await reading(page);
          await frames(page);
          await page.evaluate(`document.querySelector('input').focus(); ${scroll} = 100`);

          const readingTop = await scrollTop();

          if (kind === 'issue' && width === 390) expect(readingTop).toBeGreaterThan(0);

          release();
          await composerReady(page);
          await frames(page);
          expect(await scrollTop()).toBe(readingTop);
          expect(await focusedLabel(page)).toBe('Keep my focus');
          expect(await page.evaluate('window.commentInserting()')).toBe(false);

          // The preference's lazy Vim extension can also arrive after reading has started.
          await page.evaluate(`${scroll} = 900; window.setVimMode(true)`);

          if (width > 760) await until(page, 'window.commentInserting()');

          await frames(page);
          expect(await page.evaluate('window.commentInserting()')).toBe(width > 760);
          expect(await savedVim(page)).toBe(true);
          expect(await scrollTop()).toBe(900);
          expect(await focusedLabel(page)).toBe('Keep my focus');
          await page.evaluate(
            `window.detailClient.refetchQueries({ queryKey: ${JSON.stringify(kind === 'issue' ? ['jira', 'issue'] : ['github', 'pull'])} })`,
          );
          await expect(page.locator('body')).toContainText('Refreshed fixture description.');
          await frames(page);
          expect(await scrollTop()).toBe(900);
          await keptFocus();

          await page.evaluate(`window.detailRouter.navigate({ to: '/github' })`);
          await expect(page.locator('h1')).toHaveText('Local details');
          await frames(page);
          await page.evaluate('window.detailRouter.history.back()');
          await composerReady(page);

          if (width > 760) await until(page, 'window.commentInserting()');

          await frames(page);
          expect(await scrollTop()).toBe(900);

          // An intentional focus and edit must still reveal the comment caret.
          await page
            .locator(composer)
            .evaluate((element: HTMLElement) => element.focus({ preventScroll: true }));
          await page.keyboard.insertText('An intentional comment');
          await expect.poll(scrollTop).toBeGreaterThan(2000);
          await expect(page.locator(composer)).toBeFocused();
          await expect(page.locator(composer)).toHaveText('An intentional comment');
        } finally {
          release();
        }
      });
    }
  });
}
