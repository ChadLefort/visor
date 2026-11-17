import type { Page } from '@playwright/test';
import { expect, test, typeSequence } from '@visor/testing/browser.fixture';
import * as z from 'zod';

// Stays in Chrome: the Markdown editor is CodeMirror, which needs a real browser's layout.

// The write panel's ring, and the color a token resolves to, read the same way.
const ring = (page: Page) =>
  page.locator('.markdown-editor-panel').evaluate((panel) => {
    const probe = document.body.appendChild(document.createElement('i'));

    probe.style.color = 'var(--accent)';

    // The ring is drawn on a layer above the toolbar and the text; transparent means none.
    const layer = getComputedStyle(panel, '::after');
    const color = layer.borderTopColor;
    const style = color === 'rgba(0, 0, 0, 0)' ? 'none' : layer.borderTopStyle;
    const accent = getComputedStyle(probe).color;

    probe.remove();

    return { style, color, accent };
  });

const editor = (page: Page) => page.locator('.markdown-editor');
const text = (page: Page) => page.locator('.markdown-editor .cm-content');
const body = (page: Page) => page.locator('body');

const value = (page: Page, expected: string) =>
  expect(body(page)).toHaveAttribute('data-value', expected);

const mode = (page: Page, expected: string) =>
  expect(editor(page)).toHaveAttribute('data-vim', expected);

const HeardSchema = z.array(z.string());

const heard = async (page: Page) =>
  HeardSchema.parse(JSON.parse((await body(page).getAttribute('data-heard')) ?? '[]'));

const focusText = async (page: Page) => {
  await text(page).focus();
  await expect(text(page)).toBeFocused();
};

// The fixture's hook for setting the text from outside, as a saved draft would.
const replaceText = (page: Page, markdown: string) =>
  page.evaluate(`window.setMarkdownValue(${JSON.stringify(markdown)})`);

const setValue = async (page: Page, markdown: string) => {
  await replaceText(page, markdown);
  await value(page, markdown);
};

const vimOn = async (page: Page) => {
  await page.evaluate('window.setVimMode(true)');
  await mode(page, 'insert');
};

// Vim on, typing from the start of `markdown` in normal mode.
const vimAt = async (page: Page, markdown: string) => {
  await vimOn(page);
  await setValue(page, markdown);
  await focusText(page);
  await page.keyboard.press('Escape');
  await typeSequence(page, 'gg');
  await mode(page, 'normal');
};

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./MarkdownEditor.fixture.tsx', import.meta.url));
  await expect(text(page)).toBeAttached();
});

test('a Markdown editor with Vim on rings in its mode’s color without Tab', async ({ page }) => {
  // Focused by a click or a script, without Tab, a plain field shows just its caret.
  await focusText(page);
  expect((await ring(page)).style).toBe('none');

  await text(page).blur();
  await vimOn(page);
  await focusText(page);

  const vim = await ring(page);

  expect(vim.style).toBe('solid');
  expect(vim.color).toBe(vim.accent);
});

test('in normal mode only the text box rings, not the whole field', async ({ page }) => {
  await vimOn(page);
  await focusText(page);
  // Escape is a key, so React Aria marks the field's tabs as focused by keyboard.
  await page.keyboard.press('Escape');
  await mode(page, 'normal');

  await expect(editor(page)).toHaveCSS('outline-style', 'none');
  expect((await ring(page)).style).toBe('solid');
});

test('Vim changes words and paragraphs, repeats with dot and undoes with u', async ({ page }) => {
  await vimAt(page, 'one two\n\nsecond para\nmore\n\nthird para');

  await typeSequence(page, 'wciwTWO');
  await page.keyboard.press('Escape');
  await expect(body(page)).toHaveAttribute('data-value', /^one TWO\n/);
  await mode(page, 'normal');

  await typeSequence(page, 'jjdap');
  await value(page, 'one TWO\n\nthird para');

  await page.keyboard.press('.');
  await value(page, 'one TWO\n');

  await page.keyboard.press('u');
  await value(page, 'one TWO\n\nthird para');

  await page.keyboard.press('u');
  await value(page, 'one TWO\n\nsecond para\nmore\n\nthird para');
});

// The Write or Preview tab, a Tab in the full box and a plain button in a compact one.
const view = (page: Page, name: string) =>
  page
    .locator('.markdown-editor-tabs > *')
    .filter({ hasText: new RegExp(`^${name}$`) })
    .click();

for (const compact of [false, true])
  test(`Preview keeps Vim's mode and undo${compact ? ' in a compact box' : ''}`, async ({
    page,
  }) => {
    if (compact) {
      await page.evaluate('window.setMarkdownCompact(true)');
      await expect(page.locator('.markdown-editor-tab').first()).toBeAttached();
    }

    await vimAt(page, 'one two');
    await typeSequence(page, 'dw');
    await value(page, 'two');

    await view(page, 'Preview');
    await expect(page.locator('.markdown-editor-preview')).toBeAttached();
    await expect(
      page
        .locator('.markdown-editor-panel')
        .filter({ has: page.locator('.markdown-editor-field') }),
    ).toHaveCSS('display', 'none');

    await view(page, 'Write');
    await expect(page.locator('.markdown-editor-preview')).toHaveCount(0);
    await focusText(page);
    await expect(editor(page)).toHaveAttribute('data-vim', 'normal');

    await page.keyboard.press('Escape');
    await page.keyboard.press('u');
    await value(page, 'one two');
  });

// The page's hook for opening the editor again on Preview, as a page does for saved text.
const openPreviewed = async (page: Page) => {
  await page.evaluate('window.openMarkdownPreviewed()');
  await expect(page.locator('.markdown-editor-preview')).toBeVisible();
};

const tab = (page: Page, name: string) =>
  page.locator('.markdown-editor-tabs > *').filter({ hasText: new RegExp(`^${name}$`) });

for (const compact of [false, true])
  test(`on Preview, Vim's i goes to Write and types${compact ? ' in a compact box' : ''}`, async ({
    page,
  }) => {
    if (compact) await page.evaluate('window.setMarkdownCompact(true)');

    await vimOn(page);
    await openPreviewed(page);
    await tab(page, 'Preview').focus();

    await page.keyboard.press('i');
    await expect(page.locator('.markdown-editor-preview')).toHaveCount(0);
    await expect(text(page)).toBeFocused();
    await mode(page, 'insert');

    await page.keyboard.type('x');
    await value(page, 'xSome notes');
  });

for (const compact of [false, true])
  test(`on Preview, Enter on the tabs goes to Write and types, with Vim off${compact ? ' in a compact box' : ''}`, async ({
    page,
  }) => {
    if (compact) await page.evaluate('window.setMarkdownCompact(true)');

    await openPreviewed(page);
    await tab(page, 'Preview').focus();

    // Shift+Enter isn't the key, so the preview stays.
    await page.keyboard.press('Shift+Enter');
    await expect(page.locator('.markdown-editor-preview')).toBeVisible();

    await page.keyboard.press('Enter');
    await expect(text(page)).toBeFocused();

    await page.keyboard.type('x');
    await value(page, 'xSome notes');
  });

test('on Preview, a link in the text keeps its Enter', async ({ page }) => {
  await setValue(page, '[Docs](#docs)');
  await openPreviewed(page);
  await page.locator('.markdown-editor-preview a').focus();

  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#docs$/);
  await expect(page.locator('.markdown-editor-preview')).toBeVisible();
});

// Besides links, what takes focus inside a preview is a table's scroll region. A task list's boxes
// are disabled, and the preview renders no HTML, so no summary, and no code Copy button.
test('on Preview, a table in the text keeps i and Enter', async ({ page }) => {
  await vimOn(page);
  await setValue(page, '- [ ] Task\n\n| a |\n| - |\n| b |\n\n```ts\nconst a = 1;\n```');
  await openPreviewed(page);

  const preview = page.locator('.markdown-editor-preview');
  const table = preview.getByRole('region', { name: 'Table' });

  await expect(preview.locator('input[type="checkbox"]:not([disabled])')).toHaveCount(0);
  await expect(preview.locator('button, summary')).toHaveCount(0);

  await table.focus();
  await page.keyboard.press('i');
  await page.keyboard.press('Enter');
  await expect(preview).toBeVisible();
  await expect(table).toBeFocused();
});

test('a page changing its choice of tab leaves an open editor and its draft alone', async ({
  page,
}) => {
  await focusText(page);
  await page.keyboard.type('x');
  await value(page, 'xSome notes');

  await page.evaluate('window.setMarkdownDefaultPreview(true)');
  await page.keyboard.type('y');
  await value(page, 'xySome notes');
  await expect(tab(page, 'Write')).toHaveAttribute('aria-selected', 'true');
  await expect(text(page)).toBeFocused();
});

test('text already over its limit can be cut down but not grown', async ({ page }) => {
  // 1,010 characters against the box's 1,000, as a description written elsewhere can be.
  await replaceText(page, `ab\n${'x'.repeat(1007)}`);
  await expect.poll(async () => (await text(page).textContent())?.length).toBe(1009);
  await focusText(page);

  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await expect.poll(async () => (await body(page).getAttribute('data-value'))?.length).toBe(1008);

  const shortened = (await body(page).getAttribute('data-value')) ?? '';

  await page.keyboard.type('yyy');
  // A key after them that does change the text, so the y's were handled and added nothing.
  await page.keyboard.press('Backspace');
  await value(page, shortened.slice(0, -1));
});

test('Esc leaves insert mode in the editor, and in normal mode reaches the form', async ({
  page,
}) => {
  await vimOn(page);
  await focusText(page);
  await page.keyboard.press('Escape');
  await mode(page, 'normal');
  expect(await heard(page)).toEqual([]);

  // Enter moves a line rather than sending a half-written comment.
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect.poll(() => heard(page)).toEqual(['Escape']);
  await mode(page, 'normal');
});

test('Enter carries a list on, and ⌘Enter is the form’s', async ({ page }) => {
  await setValue(page, '');
  await focusText(page);
  await page.keyboard.type('- one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await value(page, '- one\n- two\n');

  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(async () => (await heard(page)).at(-1)).toBe('Enter');
  await value(page, '- one\n- two\n');
});

test('the toolbar and ⌘B format what’s selected', async ({ page }) => {
  await setValue(page, '');
  await focusText(page);
  await page.locator('.markdown-toolbar button[aria-label^="Bold"]').click();
  await value(page, '**text**');

  // The placeholder stays selected, so typing replaces it.
  await page.keyboard.type('loud');
  await value(page, '**loud**');

  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ControlOrMeta+i');
  await page.keyboard.type('x');
  await value(page, '**loud**\n_x_');

  await page.locator('.markdown-toolbar button[aria-label="Checklist"]').click();
  await value(page, '**loud**\n- [ ] _x_');
});

test.describe('pasting', () => {
  test.use({ permissions: ['clipboard-read', 'clipboard-write'] });

  test('a pasted image becomes an attachment and a reference in the text', async ({ page }) => {
    await focusText(page);
    await page.keyboard.press('End');
    await page.evaluate(async () => {
      const canvas = document.createElement('canvas');

      canvas.width = canvas.height = 8;
      canvas.getContext('2d')?.fillRect(0, 0, 8, 8);

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));

      if (!blob) throw new Error('The canvas made no image.');

      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    });
    await page.keyboard.press('ControlOrMeta+v');
    await expect(page.locator('.markdown-editor img')).toHaveCount(1);
    await value(page, 'Some notes [Image #1]');
  });

  test('plain paste replaces the selection and respects the typing limit', async ({ page }) => {
    await setValue(page, '');
    await focusText(page);
    await page.keyboard.insertText('draft');
    await value(page, 'draft');
    await page.evaluate(() => navigator.clipboard.writeText(' pasted\n**Markdown**'));
    await page.keyboard.press('ControlOrMeta+v');
    await value(page, 'draft pasted\n**Markdown**');
    await replaceText(page, 'x'.repeat(1000));
    await expect.poll(async () => (await text(page).textContent())?.length).toBe(1000);
    await page.keyboard.insertText('y');
    // A key after it that does change the text, so the y was handled and added nothing.
    await page.keyboard.press('Backspace');
    await value(page, 'x'.repeat(999));
  });
});

test('@ suggests people, and Enter puts the chosen one in', async ({ page }) => {
  await focusText(page);
  await page.keyboard.press('End');
  await page.keyboard.type(' @a');
  // Ada and Alan alone: the list for @a, not the one @ showed a moment before.
  await expect(page.locator('.mention-option')).toHaveText(['Ada', 'Alan']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page.locator('.mention-option')).toHaveCount(0);
  await value(page, 'Some notes @alan ');
});

test('a long text scrolls inside the box rather than growing it', async ({ page }) => {
  const box = page.locator('.markdown-editor-field .cm-editor');
  const before = (await box.boundingBox())?.height;
  const long = Array.from({ length: 80 }, (_, line) => `line ${line}`).join('\n');

  await setValue(page, long);
  expect((await box.boundingBox())?.height).toBe(before);
  expect(
    await page
      .locator('.markdown-editor-field .cm-scroller')
      .evaluate((scroller) => scroller.scrollHeight > scroller.clientHeight),
  ).toBe(true);
});

test('the bar along its bottom edge drags the editor taller or shorter, and the place keeps it', async ({
  page,
  openFixture,
}) => {
  const panel = page.locator('.markdown-editor-panel').first();
  const handle = page.getByRole('separator', { name: 'Resize editor' });
  const height = async () => Math.round((await panel.boundingBox())?.height ?? 0);
  const own = await height();

  await handle.focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect.poll(height).toBe(own + 48);

  const box = await handle.boundingBox();

  if (!box) throw new Error('The resize bar has no box.');

  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 60, { steps: 4 });
  await page.mouse.up();
  await expect.poll(height).toBe(own + 108);
  // The text fills the taller box.
  await expect
    .poll(async () => Math.round((await page.locator('.cm-scroller').boundingBox())?.height ?? 0))
    .toBeGreaterThan(own);

  // It's kept on this device, so the editor opens that tall next time.
  await openFixture(new URL('./MarkdownEditor.fixture.tsx', import.meta.url));
  await expect(text(page)).toBeAttached();
  await expect.poll(height).toBe(own + 108);

  // Shorter than it started, down to a few lines and no further.
  await handle.focus();

  for (let press = 0; press < 30; press += 1) await page.keyboard.press('ArrowUp');

  await expect.poll(height).toBe(120);

  await handle.dblclick();
  await expect.poll(height).toBe(own);
});

// A Nerd Font icon as a subagent's front matter names one: a code point in the private use area.
const ICON = '';

// The fonts Chrome drew the text inside `selector` with, by family, and how many glyphs each drew.
const drawnWith = async (page: Page, selector: string) => {
  const cdp = await page.context().newCDPSession(page);
  const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
  const { nodeIds } = await cdp.send('DOM.querySelectorAll', { nodeId: root.nodeId, selector });

  const fonts = await Promise.all(
    nodeIds.map((nodeId) =>
      cdp.send('CSS.enable').then(() => cdp.send('CSS.getPlatformFontsForNode', { nodeId })),
    ),
  );

  return fonts.flatMap((each) => each.fonts);
};

// How many glyphs the page's own 'Nerd Glyphs' face drew: the one web font with Nerd Font glyphs
// (JetBrainsMono NFM inside). A Nerd Font installed on this Mac that Chrome falls back to isn't a
// web font, so it doesn't count.
const nerdGlyphs = (
  fonts: readonly { familyName: string; isCustomFont: boolean; glyphCount: number }[],
) =>
  fonts
    .filter((font) => font.isCustomFont && /\bNF|Nerd/.test(font.familyName))
    .reduce((sum, font) => sum + font.glyphCount, 0);

const nerdFace = (page: Page) =>
  page.evaluate(
    () =>
      [...document.fonts].find((face) => face.family.replaceAll('"', '') === 'Nerd Glyphs')?.status,
  );

test('a Nerd Font icon draws from the glyphs face, in Write and in Preview, and lines keep their height', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./MarkdownEditor.fixture.tsx', import.meta.url));
  await expect(text(page)).toBeVisible();
  await setValue(page, `---\nicon: "${ICON}"\n---\nPlain line`);
  await expect(text(page)).toContainText(ICON);

  // The editor's own text asks for the face, which only loads for a glyph that needs it.
  await expect.poll(() => nerdFace(page)).toBe('loaded');
  await page.evaluate(() => document.fonts.ready);

  // JetBrains Mono draws the words, and the Nerd Font subset the icon.
  const write = await drawnWith(
    page,
    '.markdown-editor .cm-content, .markdown-editor .cm-content *',
  );

  expect(write.some((font) => font.familyName === 'JetBrains Mono')).toBe(true);
  expect(nerdGlyphs(write)).toBeGreaterThan(0);

  // The icon's line is as tall as a plain one.
  const heights = await page
    .locator('.markdown-editor .cm-line')
    .evaluateAll((lines) => lines.map((line) => Math.round(line.getBoundingClientRect().height)));

  expect(new Set(heights).size).toBe(1);

  await page.getByRole('tab', { name: 'Preview' }).click();
  await expect(page.locator('.markdown-editor-preview')).toContainText(ICON);

  const preview = await drawnWith(page, '.markdown-editor-preview, .markdown-editor-preview *');

  expect(nerdGlyphs(preview)).toBeGreaterThan(0);
});
