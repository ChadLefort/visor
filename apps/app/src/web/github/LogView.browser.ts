// It proves CodeMirror's virtual viewport, wrapping, selection and scrolling.
import type { Page } from '@playwright/test';
import { moveTouches } from '@visor/testing/browser-touch.fixture';
import { expect, test } from '@visor/testing/browser.fixture';

const holds = (page: Page, expression: string) =>
  expect.poll(() => page.evaluate(expression)).toBe(true);

const frames = (page: Page) =>
  page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  );

const stepLog = (page: Page) => page.locator('.step-log');

const setStepLogScroll = (page: Page, expression: string) =>
  page.evaluate(`document.querySelector('.step-log').scrollTop = ${expression}`);

// The step list is the one scroller: the editor never scrolls itself, the page doesn't either,
// and wrapped lines leave nothing to scroll sideways.
const scrolling = (page: Page) =>
  page.evaluate(`(() => {
    const outer = document.querySelector('.step-log');
    const view = window.logView();
    return {
      innerScroll: view.scrollDOM.scrollTop,
      overflow: getComputedStyle(view.scrollDOM).overflowY,
      pageScroll: document.scrollingElement.scrollTop,
      pageOverflow: document.scrollingElement.scrollHeight > innerHeight,
      horizontalOverflow: outer.scrollWidth > outer.clientWidth,
    };
  })()`);

const ONE_SCROLLER = {
  innerScroll: 0,
  overflow: 'visible',
  pageScroll: 0,
  pageOverflow: false,
  horizontalOverflow: false,
};

const bounded = (page: Page) =>
  expect(page.evaluate("document.querySelectorAll('.cm-line').length < 300")).resolves.toBe(true);

const view = (page: Page, expression: string) => page.evaluate(`window.logView().${expression}`);

for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({
      viewport: { width, height: 844 },
      isMobile: width === 390,
      hasTouch: width === 390,
    });

    test.beforeEach(async ({ page, openFixture }) => {
      await openFixture(new URL('./LogView.fixture.tsx', import.meta.url));
      await holds(page, 'Boolean(window.logView()?.viewport.to)');
      await frames(page);
    });

    test(`a 50,100-line log keeps a bounded DOM inside the step list's scroll at ${width}px`, async ({
      page,
    }) => {
      expect(await scrolling(page)).toEqual(ONE_SCROLLER);
      expect(await page.evaluate('innerWidth')).toBe(width);
      expect(await view(page, 'state.doc.lines')).toBe(50_100);
      await holds(page, 'window.logView().dom.getBoundingClientRect().height > 500_000');
      await bounded(page);
      await expect(page.locator('[data-log-kind=group]').first()).not.toContainText('##[group]');
      await expect(page.locator('[data-log-kind=error]').first()).toBeAttached();
      await expect(page.locator('.cm-content')).not.toContainText('##[endgroup]');

      if (width === 390) {
        await moveTouches(page, [{ from: { x: 200, y: 400 }, to: { x: 200, y: 100 } }]);
      } else {
        await page.mouse.move(200, 300);
        await page.mouse.wheel(0, 600);
      }

      await expect
        .poll(() => stepLog(page).evaluate((element) => element.scrollTop))
        .toBeGreaterThan(100);
      expect(await view(page, 'scrollDOM.scrollTop')).toBe(0);
      await setStepLogScroll(page, '500_000');
      await holds(page, 'window.logView().viewport.from > 100_000');
      await frames(page);
      await bounded(page);
      expect(await view(page, "dom.querySelectorAll('*').length < 2000")).toBe(true);
      expect(await scrolling(page)).toEqual(ONE_SCROLLER);

      await setStepLogScroll(page, "document.querySelector('.step-log').scrollHeight");
      await holds(page, 'window.logView().viewport.to === window.logView().state.doc.length');
      await bounded(page);
      await page.evaluate('window.logExpanded(false)');
      await holds(page, 'window.logView() === null');
      await page.evaluate('window.logExpanded(true)');
      await holds(page, 'Boolean(window.logView()?.viewport.to)');
      await frames(page);
      await bounded(page);
    });

    test(`a read-only log copies its selection and takes new text in place at ${width}px`, async ({
      page,
    }) => {
      await page.evaluate(String.raw`window.logText('older 🛠️\nretained 日本語\nnewer 🚀')`);
      await holds(page, 'window.logView().state.doc.lines === 3');
      await page.evaluate('window.originalLogView = window.logView()');

      // Selects the middle line as a reader does, dragging from its start to past its end.
      const text = await page
        .locator('.cm-line')
        .nth(1)
        .evaluate((line) => {
          const range = document.createRange();

          range.selectNodeContents(line);

          const { left, right, top, height } = range.getBoundingClientRect();

          return { left, right, middle: top + height / 2 };
        });

      await page.mouse.move(text.left + 1, text.middle);
      await page.mouse.down();
      await page.mouse.move(text.right + 20, text.middle, { steps: 5 });
      await page.mouse.up();
      await holds(
        page,
        'window.logView().state.selection.main.to > window.logView().state.selection.main.from',
      );
      await frames(page);
      expect(await page.evaluate(() => getSelection()?.toString())).toBe('retained 日本語');
      // What CodeMirror puts on the clipboard for a copy, read from the event it fills.
      expect(
        await page.evaluate(`(() => {
          const clipboardData = new DataTransfer();
          window.logView().contentDOM.dispatchEvent(new ClipboardEvent('copy', {bubbles: true, cancelable: true, clipboardData}));
          return clipboardData.getData('text/plain');
        })()`),
      ).toBe('retained 日本語');

      const before = await view(page, 'state.doc.toString()');

      await page.keyboard.insertText('must not insert');
      await page.keyboard.press('Backspace');
      expect(await view(page, 'state.doc.toString()')).toBe(before);
      expect(await view(page, "contentDOM.getAttribute('contenteditable')")).toBe('false');
      expect(await view(page, 'state.readOnly')).toBe(true);

      await page.evaluate(String.raw`window.logText('replaced\r\nlog 🧪')`);
      await holds(page, "window.logView().state.doc.toString().endsWith('log 🧪')");
      expect(await page.evaluate('window.originalLogView === window.logView()')).toBe(true);
      expect(await view(page, 'state.doc.lines')).toBe(2);
      expect(await view(page, 'state.doc.line(1).text')).toBe('replaced\r');
      await page.evaluate("window.logText('')");
      await holds(page, 'window.logView() === null');
      await expect(page.locator('.checks-note')).toHaveText('The job produced no log output.');
    });

    test(`a very long Unicode line wraps and scrolls with the step list at ${width}px`, async ({
      page,
    }) => {
      await page.evaluate(`window.logText('日本語 🚀 é '.repeat(10_000))`);
      await holds(page, 'window.logView().state.doc.lines === 1');
      await frames(page);
      expect(await view(page, 'state.doc.length')).toBe(90_000);
      expect(await scrolling(page)).toEqual(ONE_SCROLLER);
      await setStepLogScroll(page, "document.querySelector('.step-log').scrollHeight * 0.6");
      await expect
        .poll(() => stepLog(page).evaluate((element) => element.scrollTop))
        .toBeGreaterThan(1000);
      await frames(page);
      await expect(page.locator('.cm-line')).toHaveCount(1);
      expect(await view(page, "dom.querySelectorAll('*').length < 2000")).toBe(true);
      expect(await view(page, 'contentDOM.textContent.length < 50_000')).toBe(true);
      expect(await scrolling(page)).toEqual(ONE_SCROLLER);
    });
  });
}
