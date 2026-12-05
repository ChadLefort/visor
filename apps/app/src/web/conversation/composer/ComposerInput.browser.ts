import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';
import { z } from 'zod';

// Stays in a browser: it types into the CodeMirror composer and checks its sizes, scrolling and
// native selection.

const stateSchema = z.object({ text: z.string(), from: z.number(), to: z.number() });

const state = async (page: Page) =>
  stateSchema.parse(await page.evaluate('window.composerInput.state()'));

const text = async (page: Page) => (await state(page)).text;

const content = (page: Page) => page.locator('.cm-content');

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./ComposerInput.fixture.tsx', import.meta.url));
  await expect.poll(() => page.evaluate('Boolean(window.composerInput?.state())')).toBe(true);
});

const paste = async (page: Page, value: string) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.evaluate((copied) => navigator.clipboard.writeText(copied), value);
  await page.keyboard.press('ControlOrMeta+v');
};

test('a draft already over its limit can be cut down key by key but not grown', async ({
  page,
}) => {
  const length = async () => (await text(page)).length;

  await expect.poll(() => page.evaluate('Boolean(window.setComposerContent)')).toBe(true);
  // 20,010 characters against the composer's 20,000, as a restored draft can be.
  await page.evaluate(`window.setComposerContent('ab\\n' + 'x'.repeat(20007))`);
  await expect.poll(length).toBe(20_010);
  await content(page).focus();

  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect.poll(length).toBe(20_008);

  await page.keyboard.insertText('y');
  expect(await length()).toBe(20_008);
});

test('spellcheck stays on for the draft but not its placeholder, with no automatic corrections', async ({
  page,
}) => {
  const input = content(page);

  const expectNoCorrections = async () => {
    await expect(input).toHaveAttribute('autocorrect', 'off');
    expect(
      await input.evaluate((element) => element instanceof HTMLElement && element.spellcheck),
    ).toBe(true);
  };

  await expectNoCorrections();
  await expect(input).toHaveAttribute('aria-placeholder', 'Write a message');

  const placeholder = page.locator('.cm-placeholder-text');

  await expect(placeholder).toHaveText('');
  expect(
    await placeholder.evaluate((element) => getComputedStyle(element, '::before').content),
  ).toBe('"Write a message"');
  await input.focus();
  await page.keyboard.insertText('/he');
  await expect(page.locator('.cm-content[role=combobox]')).toBeAttached();
  await expectNoCorrections();
  await page.keyboard.press('Tab');
  await expect.poll(() => text(page)).toBe('/help ');
  await expectNoCorrections();
});

for (const width of [1024, 390]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 800 }, hasTouch: true });

    test(`the whole empty and short input is editable at ${width}px`, async ({ page }) => {
      for (const value of ['', 'useEffect']) {
        const area = await page.evaluate(() => {
          const editor = document.querySelector('.cm-editor')?.getBoundingClientRect();
          const box = document.querySelector('.cm-content')?.getBoundingClientRect();

          if (!editor || !box) throw new Error('No composer.');

          const x = editor.left + editor.width / 2;
          const y = editor.bottom - 2;

          return {
            editorHeight: editor.height,
            contentHeight: box.height,
            x,
            y,
            editable: Boolean(document.elementFromPoint(x, y)?.closest('[contenteditable=true]')),
          };
        });

        expect(area.contentHeight).toBeGreaterThanOrEqual(area.editorHeight - 1);
        expect(area.editable).toBe(true);
        await page.touchscreen.tap(area.x, area.y);
        await expect(content(page)).toBeFocused();

        if (!value) await page.keyboard.insertText('useEffect');
      }

      expect(await text(page)).toBe('useEffect');
    });
  });
}

test.describe('at 390px', () => {
  test.use({ viewport: { width: 390, height: 800 } });

  test('long messages still scroll within the composer height limit', async ({ page }) => {
    const message = Array.from({ length: 40 }, (_, index) => `Line ${index}`).join('\n');

    await content(page).focus();
    await paste(page, message);
    await expect.poll(() => text(page)).toBe(message);
    expect(
      await page.evaluate(() => {
        const editor = document.querySelector('.cm-editor');
        const scroller = document.querySelector('.cm-scroller');

        if (!editor || !scroller) throw new Error('No composer.');

        scroller.scrollTop = scroller.scrollHeight;

        return {
          bounded: editor.getBoundingClientRect().height <= window.innerHeight * 0.4,
          overflow: scroller.scrollHeight > scroller.clientHeight,
          scrolls: scroller.scrollTop > 0,
        };
      }),
    ).toEqual({ bounded: true, overflow: true, scrolls: true });
  });
});

test('typing, Markdown continuation, native selection and clipboard paste still work', async ({
  page,
}) => {
  await content(page).focus();
  await page.keyboard.insertText('- useEffect');
  await page.keyboard.press('Shift+Enter');
  expect(await text(page)).toBe('- useEffect\n- ');
  await page.keyboard.insertText('`useState`');
  await expect(page.locator('.cm-md-code').first()).toContainText('useState');

  await content(page).evaluate((element) => {
    const range = document.createRange();

    range.selectNodeContents(element);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  });
  await expect
    .poll(async () => {
      const { from, to, text: typed } = await state(page);

      return from === 0 && to === typed.length;
    })
    .toBe(true);
  expect(await page.evaluate(() => window.getSelection()?.isCollapsed)).toBe(false);
  await paste(page, 'pnpm tsconfig\n**keep Markdown**');
  await expect.poll(() => text(page)).toBe('pnpm tsconfig\n**keep Markdown**');

  // Neither the context menu nor a touch is cancelled, so the system's selection handles work.
  expect(
    await content(page).evaluate((element) => ({
      contextMenu: element.dispatchEvent(
        new MouseEvent('contextmenu', { bubbles: true, cancelable: true }),
      ),
      touchStart: element.dispatchEvent(
        new TouchEvent('touchstart', { bubbles: true, cancelable: true }),
      ),
      userSelect: getComputedStyle(element).userSelect,
      touchAction: getComputedStyle(element).touchAction,
    })),
  ).toEqual({ contextMenu: true, touchStart: true, userSelect: 'auto', touchAction: 'auto' });
});

test('Enter sends and Shift+Enter keeps a newline in the draft', async ({ page }) => {
  await content(page).focus();
  await page.keyboard.insertText('first');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.insertText('second');
  expect(await text(page)).toBe('first\nsecond');
  expect(await page.evaluate(() => document.body.dataset.submitted)).toBeUndefined();
  await page.keyboard.press('Enter');
  await expect
    .poll(() => page.evaluate(() => document.body.dataset.submitted))
    .toBe('first\nsecond');
  expect(await text(page)).toBe('first\nsecond');
});
