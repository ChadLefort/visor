// In a real browser: it saves through Vim's ex commands in CodeMirror, and reads tabs and wrapping.
import type { Page } from '@playwright/test';
import { backendCaughtUp } from '@visor/testing/browser.fixture';
import * as z from 'zod';

import { command, expect, status, test } from './file-editor-page.fixture';

const opened = (page: Page) => page.evaluate('window.openedFiles');

const runCommand = (page: Page, id: string) => page.evaluate(`window.runCommand('${id}')`);

test(':w path writes a copy from a new file, and stays on this one', async ({
  page,
  openEditor,
}) => {
  const { made, saves } = await openEditor();

  await command(page, ':w ./copy.ts');
  await expect(status(page)).toContainText('Wrote copy.ts');

  expect(made).toEqual(['copy.ts']);
  expect(saves).toHaveLength(1);
  expect(saves[0]).toMatchObject({
    path: 'copy.ts',
    revision: 'empty',
    text: 'const first = 1;\nconst second = 2;\nconst third = 3;\n',
  });
  expect(await opened(page)).toEqual([]);
});

test(':saveas path moves on to the new file', async ({ page, openEditor }) => {
  const { made, saves } = await openEditor();

  await command(page, ':saveas other.ts');
  await expect.poll(() => opened(page)).toContain('other.ts');

  expect(made).toEqual(['other.ts']);
  expect(saves[0]?.path).toBe('other.ts');
});

test('neither :w path nor :w! path overwrites what’s there, and says so', async ({
  page,
  openEditor,
}) => {
  const { made, saves } = await openEditor();

  await command(page, ':w taken.ts');
  await expect(status(page)).toContainText('already there');
  await expect(status(page)).not.toContainText('only overwrites');

  await command(page, ':w! taken.ts');
  await expect(status(page)).toContainText('only overwrites the file');

  expect(made).toEqual(['taken.ts', 'taken.ts']);
  expect(saves).toEqual([]);
  expect(await opened(page)).toEqual([]);
});

test('Save as comes from the palette, and shows what went wrong in place', async ({
  page,
  openEditor,
}) => {
  const { saves } = await openEditor();
  const search = page.locator('.finder-search input');

  await runCommand(page, 'save-as');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('src/app.ts');

  await search.selectText();
  await command(page, 'taken.ts');
  await expect(page.locator('.finder-error')).toContainText('already there');
  expect(saves).toEqual([]);

  await search.selectText();
  await command(page, 'fresh.ts');
  await expect.poll(() => opened(page)).toContain('fresh.ts');
  expect(saves[0]?.path).toBe('fresh.ts');
});

// Refused before it starts, a save leaves the refusal showing; one that started would clear it. The
// fake backend then catches up on anything the page did ask for.
const refusedAgain = async (page: Page, typed: string, refusal: string) => {
  await command(page, typed);
  await expect(status(page)).toContainText(refusal);
  await backendCaughtUp(page);
};

test('with editing off, :w path and :saveas path change nothing', async ({ page, openEditor }) => {
  const { made } = await openEditor({ search: '?read-only' });

  await command(page, ':w copy.ts');
  await expect(status(page)).toContainText('Turn on Edit files');
  await refusedAgain(page, ':saveas copy.ts', 'Turn on Edit files');

  expect(made).toEqual([]);
  expect(await opened(page)).toEqual([]);
  expect(await runCommand(page, 'save-as')).toBe(false);
});

const NOT_UTF8 = encodeURIComponent('This file is not UTF-8 text, so Visor can only show it.');

test('a file in another encoding is named, read-only, and saving says why not', async ({
  page,
  openEditor,
}) => {
  const { saves, made } = await openEditor({
    search: `?encoding=Windows-1252&refused=${NOT_UTF8}&text=caf%C3%A9`,
  });

  await expect(status(page)).toContainText('Windows-1252');
  await expect(status(page)).toContainText('Read-only');

  await page.keyboard.type('x');
  expect(await page.evaluate('window.documentText()')).toBe('café');

  await command(page, ':w');
  await expect(status(page)).toContainText('not UTF-8');
  await refusedAgain(page, ':w copy.txt', 'not UTF-8');

  expect(saves).toEqual([]);
  expect(made).toEqual([]);
});

test('an ordinary file says UTF-8', async ({ page, openEditor }) => {
  await openEditor();
  await expect(status(page)).toContainText('UTF-8');
  await expect(status(page)).not.toContainText('Too big');
});

const TOO_BIG = encodeURIComponent('Visor can only save files up to 2 MB.');

test('a big file says it’s too big to edit, and gets no colors or language server', async ({
  page,
  openEditor,
}) => {
  // The page's clock, so the wait for HEAD that an ordinary file starts can be run out at once.
  await page.clock.install();

  const { heads, saves } = await openEditor({ search: `?large&refused=${TOO_BIG}` });

  await expect(status(page)).toContainText('Too big to edit');
  await expect(page.locator('.cm-line span[style*="color"]')).toHaveCount(0);
  expect(await runCommand(page, 'go-to-definition')).toBe(false);

  await command(page, ':w');
  await expect(status(page)).toContainText('up to 2 MB');
  expect(saves).toEqual([]);
  await page.clock.runFor(600);
  await backendCaughtUp(page);
  expect(heads).toEqual([]);
});

test('.editorconfig adjusts the indent just after the file opens, without holding it up', async ({
  page,
  openEditor,
}) => {
  const { releaseEditorConfig } = await openEditor({
    editorConfig: { indentStyle: 'tab', tabWidth: 8 },
  });

  // The file's there at once, under what the text says, and takes the config when it comes.
  await expect(status(page)).toContainText('Spaces: 2');
  releaseEditorConfig();
  await expect(status(page)).toContainText('Tabs');
  await expect(page.locator('.cm-content')).toHaveCSS('tab-size', '8');

  await page.keyboard.type('Oa');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Escape');
  expect(await page.locator('.cm-line').first().textContent()).toBe('\ta');
});

test('.editorconfig sets the line endings of a file with none yet', async ({
  page,
  openEditor,
}) => {
  const { releaseEditorConfig, saves } = await openEditor({
    search: '?text=one',
    editorConfig: { endOfLine: 'crlf' },
  });

  releaseEditorConfig();
  await expect(status(page)).toContainText('CRLF');
  await page.keyboard.type('otwo');
  await page.keyboard.press('Escape');
  await command(page, ':w');
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]?.text).toBe('one\r\ntwo');
});

test('a file that already ends its lines keeps doing so, whatever .editorconfig says', async ({
  page,
  openEditor,
}) => {
  // The tabs show when the config has landed.
  const { releaseEditorConfig } = await openEditor({
    editorConfig: { endOfLine: 'crlf', indentStyle: 'tab' },
  });

  releaseEditorConfig();
  await expect(status(page)).toContainText('Tabs');
  await expect(status(page)).toContainText('LF');
  await expect(status(page)).not.toContainText('CRLF');
});

const setLanguageSettings = (page: Page, settings: object) =>
  page.evaluate(`window.setLanguageSettings(${JSON.stringify(settings)})`);

const content = (page: Page) => page.locator('.cm-content');

test('a language’s settings apply at once to its open files', async ({ page, openEditor }) => {
  const { saves } = await openEditor();

  // A flat file has nothing to show, so the language's say counts.
  await setLanguageSettings(page, { TypeScript: { tabs: true, wrap: true, format: false } });
  await expect(status(page)).toContainText('Tabs');
  await expect(content(page)).toHaveClass(/\bcm-lineWrapping\b/);

  await command(page, 'x:w');
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]?.format).toBe(false);

  await setLanguageSettings(page, { TypeScript: { width: 5 } });
  await expect(status(page)).toContainText('Spaces: 5');
  await expect(content(page)).not.toHaveClass(/\bcm-lineWrapping\b/);
});

test('another language’s settings don’t touch this file', async ({ page, openEditor }) => {
  await openEditor();
  // TypeScript's width in the same change shows when it has landed.
  await setLanguageSettings(page, { Python: { tabs: true, wrap: true }, TypeScript: { width: 4 } });
  await expect(status(page)).toContainText('Spaces: 4');
  await expect(status(page)).not.toContainText('Tabs');
  await expect(content(page)).not.toHaveClass(/\bcm-lineWrapping\b/);
});

const SettingsSchema = z.object({ state: z.object({ languages: z.unknown() }) });

const savedLanguages = async (page: Page) => {
  const saved = await page.evaluate(() => localStorage.getItem('visor:editor:settings'));

  return SettingsSchema.parse(JSON.parse(saved ?? 'null')).state.languages;
};

test('the wrap keys change the language’s choice when it has one', async ({ page, openEditor }) => {
  await openEditor();
  await setLanguageSettings(page, { TypeScript: { wrap: true } });
  await expect(content(page)).toHaveClass(/\bcm-lineWrapping\b/);
  await command(page, ':set nowrap');
  await expect(content(page)).not.toHaveClass(/\bcm-lineWrapping\b/);
  await expect.poll(() => savedLanguages(page)).toEqual({ TypeScript: { wrap: false } });
});
