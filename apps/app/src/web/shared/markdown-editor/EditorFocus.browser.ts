import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';
import * as z from 'zod';

// Stays in Chrome: the Markdown editor is CodeMirror, which needs a real browser's layout.

const editor = (page: Page) => page.locator('.markdown-editor');
const text = (page: Page) => page.locator('.markdown-editor .cm-content');
const body = (page: Page) => page.locator('body');
const focusButton = (page: Page) => page.getByRole('button', { name: 'Focus', exact: true });
const exitButton = (page: Page) => page.getByRole('button', { name: 'Exit focus', exact: true });
const layer = (page: Page) => page.locator('.markdown-focus');

const value = (page: Page, expected: string) =>
  expect(body(page)).toHaveAttribute('data-value', expected);

const mode = (page: Page, expected: string) =>
  expect(editor(page)).toHaveAttribute('data-vim', expected);

const SavedSchema = z.array(z.string());

const saved = async (page: Page) =>
  SavedSchema.parse(JSON.parse((await body(page).getAttribute('data-saved')) ?? '[]'));

const tab = (page: Page, name: string) =>
  page.locator('.markdown-editor-tabs > *').filter({ hasText: new RegExp(`^${name}$`) });

const focusText = async (page: Page) => {
  await text(page).focus();
  await expect(text(page)).toBeFocused();
};

const enterFocus = async (page: Page) => {
  await focusButton(page).click();
  await expect(layer(page)).toBeVisible();
  await expect(exitButton(page)).toHaveAttribute('aria-pressed', 'true');
  // The editor grows from its place to the window before it's measured.
  await page.waitForFunction(() =>
    document.getAnimations().every((animation) => animation.playState !== 'running'),
  );
};

const vimOn = async (page: Page) => {
  await page.evaluate('window.setVimMode(true)');
  await mode(page, 'insert');
};

// The text's own element, marked, so a remount would show as a new one without the mark.
const markText = (page: Page) =>
  text(page).evaluate((element) => element.setAttribute('data-same', 'yes'));

// Whether the key's default, the browser's Save Page, was prevented. A stopped key never reaches
// the window, so it's read once the whole press is over.
const watchDefault = (page: Page) =>
  page.evaluate(() => {
    document.body.dataset.prevented = '';
    document.addEventListener(
      'keydown',
      (event) => {
        if (event.key !== 's') return;

        setTimeout(() => {
          document.body.dataset.prevented = String(event.defaultPrevented);
        });
      },
      true,
    );
  });

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./MarkdownEditor.fixture.tsx', import.meta.url));
  await expect(text(page)).toBeAttached();
});

test('Focus moves the same editor over the window and back: text, undo and the tab carry over', async ({
  page,
}) => {
  await markText(page);
  await focusText(page);
  await page.keyboard.press('End');
  await page.keyboard.type(' one');

  await enterFocus(page);
  await expect(text(page)).toHaveAttribute('data-same', 'yes');
  await focusText(page);
  // At the other end, so CodeMirror keeps it apart from the first in its history.
  await page.keyboard.press('Home');
  await page.keyboard.type('two ');
  await value(page, 'two Some notes one');

  await tab(page, 'Preview').click();
  await expect(page.locator('.markdown-focus .markdown-editor-preview')).toContainText('two');
  await expect(text(page)).toHaveAttribute('data-same', 'yes');

  await exitButton(page).click();
  await expect(layer(page)).toHaveCount(0);
  await expect(focusButton(page)).toBeFocused();
  await expect(tab(page, 'Preview')).toHaveAttribute('aria-selected', 'true');
  await expect(text(page)).toHaveAttribute('data-same', 'yes');

  await tab(page, 'Write').click();
  await focusText(page);
  await page.keyboard.press('ControlOrMeta+z');
  await value(page, 'Some notes one');
  await page.keyboard.press('ControlOrMeta+z');
  await value(page, 'Some notes');
});

test('focus mode fills the window edge to edge, with the label at the top left', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await enterFocus(page);

  const box = await editor(page).boundingBox();

  expect(box).toEqual({ x: 0, y: 0, width: 1440, height: 900 });

  const label = await page.locator('.markdown-focus .markdown-editor-label').boundingBox();

  expect(label?.x).toBeLessThan(40);
  expect(label?.y).toBeLessThan(40);
  // The toolbar spans the window, and the text keeps its own padding from the edge.
  expect((await page.locator('.markdown-focus .markdown-toolbar').boundingBox())?.width).toBe(1440);
  await expect(text(page)).not.toHaveCSS('padding-left', '0px');
});

test('Esc leaves focus mode and focus lands on Focus again', async ({ page }) => {
  await enterFocus(page);
  await focusText(page);

  await page.keyboard.press('Escape');
  await expect(layer(page)).toHaveCount(0);
  await expect(focusButton(page)).toBeFocused();
  await expect(focusButton(page)).toHaveAttribute('aria-pressed', 'false');
});

test('with Vim, Esc leaves insert mode first and a second Esc leaves focus mode', async ({
  page,
}) => {
  await vimOn(page);
  await enterFocus(page);
  await focusText(page);
  await mode(page, 'insert');

  await page.keyboard.press('Escape');
  await mode(page, 'normal');
  await expect(layer(page)).toBeVisible();

  // A half-typed command drops on Esc, and focus mode stays.
  await typeSequence(page, 'd');
  await page.keyboard.press('Escape');
  await expect(layer(page)).toBeVisible();

  await page.keyboard.press('v');
  await mode(page, 'visual');
  await page.keyboard.press('Escape');
  await mode(page, 'normal');
  await expect(layer(page)).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(layer(page)).toHaveCount(0);
  await mode(page, 'normal');
});

test('Esc closes the people list without leaving focus mode', async ({ page }) => {
  await enterFocus(page);
  await focusText(page);
  await page.keyboard.press('End');
  await page.keyboard.type(' @a');
  await expect(page.getByRole('listbox', { name: 'People' })).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('listbox', { name: 'People' })).toHaveCount(0);
  await expect(layer(page)).toBeVisible();
});

test('a dragged height stays out of focus mode and is there again after', async ({ page }) => {
  const handle = page.getByRole('separator', { name: 'Resize editor' });

  await handle.focus();

  for (let step = 0; step < 4; step += 1) await page.keyboard.press('ArrowDown');

  await expect(editor(page)).toHaveAttribute('data-resized', 'true');

  const before = await page.locator('.markdown-editor-panel').first().boundingBox();

  await enterFocus(page);
  await expect(editor(page)).not.toHaveAttribute('data-resized', 'true');

  await exitButton(page).click();
  await expect(editor(page)).toHaveAttribute('data-resized', 'true');
  expect(await page.locator('.markdown-editor-panel').first().boundingBox()).toEqual(before);
});

test('focus mode covers a dialog the editor is in, and Esc comes back to the dialog', async ({
  page,
}) => {
  await page.evaluate('window.setMarkdownInDialog(true)');
  await expect(page.locator('.form-modal')).toBeVisible();
  await focusText(page);
  await page.keyboard.press('End');
  await page.keyboard.type(' draft');

  await enterFocus(page);

  // The layer is what's on top in the middle of the window, over the dialog.
  const top = await page.evaluate(() =>
    Boolean(document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('.markdown-focus')),
  );

  expect(top).toBe(true);

  // The dialog under it is out of reach while focus mode is open.
  const inert = () =>
    page.locator('.form-modal-overlay').evaluate((overlay) => Boolean(overlay.closest('[inert]')));

  await expect.poll(inert).toBe(true);

  await page.keyboard.press('Escape');
  await expect(layer(page)).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: 'Host' })).toBeVisible();
  await expect.poll(inert).toBe(false);
  await expect(page.locator('.form-modal .cm-content')).toBeVisible();
  await expect(focusButton(page)).toBeFocused();
  await value(page, 'Some notes draft');
});

test('on a phone, Focus shows and focus mode is a full-screen sheet with 16px text', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(focusButton(page)).toBeVisible();

  await enterFocus(page);
  expect(await editor(page).boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  await expect(page.locator('.markdown-focus .cm-editor')).toHaveCSS('font-size', '16px');
});

// The Mac app's frameless, see-through window: the attributes it sets on the page, and the rail
// collapsed beside the buttons, or not there at all.
const macWindow = (page: Page, rail: boolean) =>
  page.evaluate((collapsed) => {
    const root = document.documentElement;

    root.setAttribute('data-desktop-frame', '');
    root.setAttribute('data-window-translucent', '');
    root.style.setProperty('--window-opacity', '40%');

    if (!collapsed) return;

    const shell = document.body.appendChild(document.createElement('div'));
    const sidebar = shell.appendChild(document.createElement('nav'));

    shell.className = 'app-shell';
    sidebar.className = 'sidebar';
    sidebar.dataset.collapsed = 'true';
  }, rail);

// The alpha of each surface's own background, drawn to read it: 0 for none, 255 for solid.
const surfaces = (page: Page) =>
  page.evaluate(() => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });

    const alpha = (selector: string) => {
      const element = document.querySelector(selector);

      if (!context || !element) return -1;

      context.clearRect(0, 0, 1, 1);
      context.fillStyle = getComputedStyle(element).backgroundColor;
      context.fillRect(0, 0, 1, 1);

      return context.getImageData(0, 0, 1, 1).data[3];
    };

    return {
      root: alpha('.markdown-focus'),
      bar: alpha('.markdown-focus .markdown-editor-bar'),
      panel: alpha('.markdown-focus .markdown-editor-panel:not([hidden])'),
      toolbar: alpha('.markdown-focus .markdown-toolbar'),
    };
  });

for (const rail of [false, true])
  test(`in the Mac app's see-through window, focus mode is solid and clears the window's buttons${rail ? ' beside the rail' : ''}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1288, height: 703 });
    await macWindow(page, rail);
    await enterFocus(page);

    for (const view of ['Write', 'Preview']) {
      await tab(page, view).click();

      const { root, bar, panel, toolbar } = await surfaces(page);

      expect(root).toBe(255);
      expect(bar).toBe(255);
      // Drawn over the solid layer: their own colors are solid, or none at all.
      expect([0, 255]).toContain(panel);

      if (view === 'Write') expect([0, 255]).toContain(toolbar);
    }

    // The window's buttons: 52px wide at x 20, y 28 by the sidebar's heading, or x 81, y 19 beside
    // the collapsed rail. The label starts after them, and the bar centres on them.
    const buttons = rail ? { right: 133, middle: 25 } : { right: 72, middle: 34 };

    const [label, bar, write, exit] = await Promise.all(
      [
        '.markdown-editor-label',
        '.markdown-editor-bar',
        '.markdown-editor-tabs',
        '.markdown-editor-focus',
      ].map((selector) => page.locator(`.markdown-focus ${selector}`).boundingBox()),
    );

    expect(label?.x).toBeGreaterThan(buttons.right);
    expect(Math.abs((bar?.y ?? 0) + (bar?.height ?? 0) / 2 - buttons.middle)).toBeLessThanOrEqual(
      1,
    );
    // Save, Write and Preview and Focus are one row of the same height.
    expect(exit?.height).toBeCloseTo(write?.height ?? 0, 0);
    expect(exit?.y).toBeCloseTo(write?.y ?? 0, 0);
    expect(exit?.width).toBeCloseTo(exit?.height ?? 0, 0);
  });

test('a host can leave Focus out', async ({ page }) => {
  await expect(focusButton(page)).toBeVisible();
  await page.evaluate('window.setMarkdownFocusMode(false)');
  await expect(focusButton(page)).toHaveCount(0);
  await expect(text(page)).toBeVisible();
});

for (const vim of ['off', 'insert', 'normal'])
  test(`the save key saves the host's form with the text in focus mode, Vim ${vim}`, async ({
    page,
  }) => {
    if (vim !== 'off') await vimOn(page);

    await enterFocus(page);
    await focusText(page);
    await page.keyboard.press('End');
    await page.keyboard.type('!');

    if (vim === 'normal') {
      await page.keyboard.press('Escape');
      await mode(page, 'normal');
    }

    await watchDefault(page);
    await page.keyboard.press('ControlOrMeta+s');
    await expect.poll(() => saved(page)).toEqual(['Some notes!']);
    await expect(body(page)).toHaveAttribute('data-prevented', 'true');
    await expect(layer(page).getByRole('status')).toHaveText('Saved');
    await expect(layer(page)).toBeVisible();
  });

test('the save key works from Preview, and Ctrl+S too on a Mac', async ({ page }) => {
  await enterFocus(page);
  await focusText(page);
  await page.keyboard.press('End');
  await page.keyboard.type('?');
  await tab(page, 'Preview').click();

  await page.keyboard.press('Control+s');
  await expect.poll(() => saved(page)).toEqual(['Some notes?']);
});

test('a failed save keeps focus mode open, with the text and the error', async ({ page }) => {
  await page.evaluate('window.setMarkdownSaveFails(true)');
  await enterFocus(page);
  await focusText(page);
  await page.keyboard.press('End');
  await page.keyboard.type('!');

  await page.keyboard.press('ControlOrMeta+s');
  await expect(layer(page).getByRole('alert')).toHaveText(/could not be saved/);
  await expect(layer(page)).toBeVisible();
  await value(page, 'Some notes!');
  await expect(layer(page).getByRole('button', { name: /^Save/ })).toBeEnabled();
});

test('the save key saves outside focus mode too, and never opens the browser’s Save', async ({
  page,
}) => {
  await focusText(page);
  await watchDefault(page);

  // Nothing to save yet: the key still stops at the editor.
  await page.keyboard.press('ControlOrMeta+s');
  await expect(body(page)).toHaveAttribute('data-prevented', 'true');
  expect(await saved(page)).toEqual([]);

  await page.keyboard.type('x');
  await page.keyboard.press('ControlOrMeta+s');
  await expect.poll(() => saved(page)).toEqual(['xSome notes']);
});
