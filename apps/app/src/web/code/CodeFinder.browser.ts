// What a person does with the picker's own keys, which need trusted events, the leader keys, real
// clicks and open editors stays here. CodeFinder.test.tsx covers the rest in-process.
import type { Page } from '@playwright/test';
import { expect, fakeBackend, test as base, typeSequence } from '@visor/testing/browser.fixture';

import { FILES, finderProject } from './code-finder-server.fixture';

type Project = Awaited<ReturnType<typeof finderProject>>;

// A real folder behind the real code routes, and the finder over it with these tabs open.
const test = base.extend<{ tabs: string[]; project: Project }>({
  tabs: [[], { option: true }],
  project: [
    async ({ page, openFixture, tabs }, use) => {
      const project = await finderProject();
      const query = new URLSearchParams({ folder: project.folder });

      for (const tab of tabs) query.append('tab', tab);

      try {
        await fakeBackend(page, project.handleRequest);
        await openFixture(new URL('./CodeFinder.fixture.tsx', import.meta.url), {
          search: `?${query}`,
        });

        if (tabs.length) await expect(page.locator('.cm-content')).toHaveCount(tabs.length);
        else await expect(page.locator('main')).toBeAttached();

        await expect.poll(() => page.evaluate('window.commandIds()')).toContain('search-code');
        await use(project);
      } finally {
        await project.close();
      }
    },
    { auto: true },
  ],
});

test.use({ viewport: { width: 1280, height: 800 } });

const texts = (page: Page, selector: string) => page.locator(selector).allTextContents();

// The finder keeps the last search's rows up while the next loads, which can look the same, so
// anything read from the rows or the count waits for the search to have finished.
const settled = async (page: Page) =>
  (await page.locator('.finder-results:not([aria-busy])').count()) > 0;

const searchField = (page: Page) => page.locator('.finder-prompt input').first();

// Typed into the search once it has focus, so no key goes elsewhere, and done once that search
// has finished.
const typeQuery = async (page: Page, query: string) => {
  await expect(page.locator('.finder-prompt input:focus')).toHaveCount(1);
  await page.keyboard.type(query);
  await expect(searchField(page)).toHaveValue(query);
  await expect.poll(() => settled(page)).toBe(true);
};

// Each row's text, with what's replaced marked, once the finished search says that.
const rowsAre = (page: Page, expected: string[]) =>
  expect
    .poll(async () =>
      (await settled(page))
        ? page
            .locator('.finder-row')
            .evaluateAll((rows) =>
              rows.map((row) =>
                [...row.querySelectorAll('.finder-text, .finder-name, .finder-replace-note')]
                  .map((part) =>
                    part.querySelector('del, ins')
                      ? [...part.childNodes]
                          .map((node) =>
                            node.nodeName === 'DEL'
                              ? `[-${node.textContent}-]`
                              : node.nodeName === 'INS'
                                ? `{+${node.textContent}+}`
                                : node.textContent,
                          )
                          .join('')
                      : part.textContent,
                  )
                  .join(' '),
              ),
            )
        : undefined,
    )
    .toEqual(expected);

const result = (page: Page, expected: string) =>
  expect
    .poll(async () => (await texts(page, '.finder-replace-result[role="status"]')).join(''))
    .toMatch(new RegExp(`^${RegExp.escape(expected)}`));

// The Replace field's count, once the search it counts has finished.
const replaceCount = (page: Page) =>
  expect.poll(async () =>
    (await settled(page)) ? (await texts(page, '.finder-prompt .finder-count')).at(-1) : undefined,
  );

// Rows from the query before stay up while the next one loads, and can look just the same, and
// Replace waits for what it would change to land. So Enter goes once the button is ready, as a
// person would see it, rather than on rows or a count that may still be the last query's.
const pressReplace = async (page: Page) => {
  await expect(page.locator('.finder-prompt .button-primary:not(:disabled)')).toBeAttached();
  await page.keyboard.press('Enter');
};

// Space s r from outside any field, then the search and the replacement.
const startReplace = async (page: Page, query: string, replacement: string) => {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await typeSequence(page, ' sr');
  await expect(page.locator('.finder-prompt')).toHaveCount(2);
  await typeQuery(page, query);
  await page.locator('input[aria-label="Replace with"]').focus();
  await page.keyboard.type(replacement);
};

const focusedLabel = (page: Page) =>
  page.evaluate(() => document.activeElement?.getAttribute('aria-label'));

const tabText = (page: Page, path: string) =>
  page.locator(`[data-tab="${path}"] .cm-content`).textContent();

test('Space s r previews a change, applies one file straight away and undoes it', async ({
  page,
  project,
}) => {
  await startReplace(page, 'name: bob', 'name: carol');
  await rowsAre(page, ['three.ts', '[-name: bob-]{+name: carol+}']);

  await pressReplace(page);
  await result(page, 'Replaced 1 in 1 file.');
  expect(await project.onDisk('lib/three.ts')).toBe('name: alice\nname: carol\n');

  await page.keyboard.press('Alt+u');
  await result(page, 'Undid 1 in 1 file.');
  expect(await project.onDisk('lib/three.ts')).toBe(FILES['lib/three.ts'] ?? '');
  expect(await texts(page, '.finder-replace-result button')).toEqual([]);
});

test('The toggle key takes the highlighted match out and moves on', async ({ page, project }) => {
  await startReplace(page, 'name:', 'who:');
  await replaceCount(page).toBe('2 in 1 file');

  // The file row first, then its first match.
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Alt+x');
  await replaceCount(page).toBe('1 in 1 file');

  await page.keyboard.press('ControlOrMeta+Enter');
  await result(page, 'Replaced 1 in 1 file.');
  expect(await project.onDisk('lib/three.ts')).toBe('name: alice\nwho: bob\n');
});

test.describe('with two files open', () => {
  test.use({ tabs: ['src/one.ts', 'src/two.ts'] });

  test('A file with unsaved edits is left out and named, and a clean tab shows the new text', async ({
    page,
    project,
  }) => {
    await page.locator('[data-tab="src/two.ts"] .cm-content').focus();
    await page.keyboard.press('i');
    await page.keyboard.type('// wip ');
    await expect.poll(() => tabText(page, 'src/two.ts')).toContain('// wip');
    await page.keyboard.press('Escape');

    await startReplace(page, 'alpha', 'beta');
    await expect.poll(() => texts(page, '.finder-replace-note')).toContain('Unsaved edits');
    await replaceCount(page).toBe('6 in 3 files');

    await pressReplace(page);
    await expect(page.locator('[role="alertdialog"]')).toHaveCount(1);
    await page.locator('[role="alertdialog"] button').last().click();
    await result(page, 'Replaced 6 in 3 files. Skipped src/two.ts, which has unsaved edits.');

    expect(await project.onDisk('src/two.ts')).toBe(FILES['src/two.ts'] ?? '');
    await expect.poll(() => tabText(page, 'src/one.ts')).toContain('const beta = 1');
    expect(await tabText(page, 'src/two.ts')).toContain('// wip');
  });
});

test('A real click on a row’s box leaves focus in the field and the finder open', async ({
  page,
}) => {
  await startReplace(page, 'name:', 'who:');
  await replaceCount(page).toBe('2 in 1 file');

  await page.locator('[aria-label="Replace at lib/three.ts:1"]').click();
  await replaceCount(page).toBe('1 in 1 file');
  expect(await focusedLabel(page)).toBe('Replace with');
});

test('Keys stay in the Replace field as results move', async ({ page }) => {
  await startReplace(page, 'name:', 'who:');
  await replaceCount(page).toBe('2 in 1 file');

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Control+n');
  await page.keyboard.type('x');
  await expect.poll(async () => (await texts(page, '.finder-row ins')).join()).toBe('who:x,who:x');
  expect(await focusedLabel(page)).toBe('Replace with');
  expect(await texts(page, '.finder-preview-path')).toEqual(['lib/three.ts:2']);
});

test.describe('with the file open', () => {
  test.use({ tabs: ['lib/three.ts'] });

  test('A clean open file takes a replace and its undo as Visor’s own, not as changes to review', async ({
    page,
  }) => {
    const shows = (text: string) =>
      expect.poll(async () => (await texts(page, '.cm-content'))[0]).toContain(text);

    // A change to review is decided in the same editor update that shows the new text, and marks
    // its lines there, so once the text shows, no marks means there's nothing to review.
    const reviewing = page.locator('.file-review-bar, .cm-review-line');

    await startReplace(page, 'name: bob', 'name: carol');
    await rowsAre(page, ['three.ts', '[-name: bob-]{+name: carol+}']);
    await pressReplace(page);
    await result(page, 'Replaced 1 in 1 file.');
    await shows('name: carol');
    expect(await reviewing.count()).toBe(0);

    await page.keyboard.press('Alt+u');
    await result(page, 'Undid 1 in 1 file.');
    await shows('name: bob');
    expect(await reviewing.count()).toBe(0);
  });
});

test('Space in the normal prompt toggles the highlighted match without changing the query', async ({
  page,
  project,
}) => {
  await startReplace(page, 'name:', 'who:');
  await replaceCount(page).toBe('2 in 1 file');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await page.keyboard.press(' ');
  await replaceCount(page).toBe('1 in 1 file');
  await expect(page.locator('input[aria-label="Search file contents"]')).toHaveValue('name:');
  await page.keyboard.press('ControlOrMeta+Enter');
  await result(page, 'Replaced 1 in 1 file.');
  expect(await project.onDisk('lib/three.ts')).toBe('name: alice\nwho: bob\n');
});

test('Ctrl+J and Ctrl+K in the normal prompt step through the results', async ({ page }) => {
  const path = async () => (await texts(page, '.finder-preview-path')).join();

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(' ');
  await page.keyboard.press('/');
  await expect(page.locator('.finder-prompt')).toHaveCount(1);
  await typeQuery(page, 'alpha');
  expect((await texts(page, '.finder-row .finder-text')).length).toBeGreaterThan(1);
  await page.keyboard.press('Escape');

  const first = await path();

  await page.keyboard.press('Control+j');
  await expect.poll(path).not.toBe(first);
  await page.keyboard.press('Control+k');
  await expect.poll(path).toBe(first);
  await expect(page.locator('.finder-prompt input:focus')).toHaveCount(1);
});

test("A preview that's still reading its file holds the preview's place, with no editor bars around it", async ({
  page,
}) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  // Registered after the project's routes, so it's asked first, and hands the file on once released.
  await fakeBackend(page, async (request) => {
    if (new URL(request.url).pathname === '/api/code/file') await held;

    return undefined;
  });

  const preview = page.locator('.finder-preview');

  // The path line, and where the file's lines start under it.
  const places = () =>
    preview.evaluate((element) =>
      ['.finder-preview-path', '.code-file'].map((selector) =>
        Math.round(element.querySelector(selector)?.getBoundingClientRect().top ?? -1),
      ),
    );

  try {
    await startReplace(page, 'name: bob', 'name: carol');
    await expect(preview.getByRole('status', { name: 'Opening the file' })).toBeAttached();
    await expect(preview.locator('.symbol-breadcrumbs, .code-status')).toHaveCount(0);

    const loading = await places();

    release();
    await expect(preview.getByRole('status', { name: 'Opening the file' })).toHaveCount(0);
    expect(await places()).toEqual(loading);
  } finally {
    release();
  }
});
