// In a real browser: the Code view's split, its keys, its terminal beside the file and closing it.
import type { Page } from '@playwright/test';
import {
  rightClick,
  whichKey,
} from '@visor/editor/testing/file-editor/file-editor-page.fixture.ts';
import { expect, fakeBackend, test as base } from '@visor/testing/browser.fixture';
import * as z from 'zod';

import { drawn, ex, keys } from './code-editor-page.fixture';

const TEXTS: Record<string, string> = {
  'src/a.ts': 'const one = 1;\nconst two = 2;\nconst three = 3;\n',
  'src/b.ts': 'const b = 2;\n',
  'src/a.test.ts': `describe('adding', () => {\n  it("it's right", () => {\n    check();\n  });\n});\n`,
  'package.json': '{"scripts":{"build":"vite build","a b":"echo"}}',
  'bun.lock': '',
  Makefile: 'all:\n\techo all\n',
  'README.md': '# Hello\n',
  'src/page.html': '<a>text</a> tail\n',
  'src/calls.ts': 'run(first);\n',
};

// The folder's files, and what the page typed into a terminal.
const splitBackend = () => {
  const typed: string[] = [];
  const written = new Map<string, unknown>();
  let saves = 0;

  const handleRequest = async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/file' && request.method === 'POST') {
      const body = (await request.json()) as { path: string };

      saves += 1;

      const saved = { ...body, size: 1, revision: `saved${saves}` };

      written.set(body.path, saved);

      return Response.json(saved);
    }

    if (pathname === '/api/code/file') {
      const path = searchParams.get('path') ?? '';

      return Response.json(
        written.get(path) ?? { path, size: 1, text: TEXTS[path] ?? '', revision: `r-${path}` },
      );
    }

    if (pathname === '/api/code/head') return Response.json({ unavailable: 'Not in HEAD' });

    if (pathname.endsWith('/input')) {
      typed.push(((await request.json()) as { data: string }).data);

      return Response.json({ ok: true });
    }

    return undefined;
  };

  return { handleRequest, typed };
};

// Ready to type, focused explicitly as the shared editor fixture does; the editor package's split
// test covers the focus it takes on its own. A split put back on reload focuses its first pane.
const ready = async (page: Page) => {
  await expect(page.locator('[data-commands-ready]')).toBeAttached();
  await page.locator('.cm-content').first().focus();
  await expect(page.locator('.cm-content:focus')).toHaveCount(1);
};

// Opens the split at `search`, and gives what was typed into its terminal.
const test = base.extend<{ openSplit: (search?: string) => Promise<string[]> }>({
  openSplit: async ({ page, openFixture }, use) => {
    await use(async (search = '') => {
      const { handleRequest, typed } = splitBackend();

      await fakeBackend(page, handleRequest);
      await openFixture(new URL('./CodeSplit.fixture.tsx', import.meta.url), {
        search,
      });
      await ready(page);

      return typed;
    });
  },
});

// A desktop's width, since a phone's hides the divider.
test.use({ viewport: { width: 1200, height: 800 } });

const pane = (page: Page, name: string) => page.locator(`[data-pane="${name}"]`);

const inPane = (page: Page, name: string) =>
  expect(pane(page, name).locator('.cm-content')).toBeFocused();

const showsFile = (page: Page, name: string, path: string) =>
  expect(pane(page, name).locator('.code-status-path')).toHaveText(path);

const panes = (page: Page) => page.locator('[data-pane]');

const textOf = (page: Page, name: string) => pane(page, name).locator('.cm-content').innerText();

// Which pane has the keys, going by where the focus really is.
const focused = (page: Page) =>
  page.evaluate(() => document.activeElement?.closest('[data-pane]')?.getAttribute('data-pane'));

const PreferencesSchema = z.object({ state: z.object({ vim: z.boolean() }) });

const savedVim = async (page: Page) => {
  const saved = await page.evaluate(() => localStorage.getItem('visor:preferences:app'));

  return PreferencesSchema.parse(JSON.parse(saved ?? 'null')).state.vim;
};

const ctrl = (page: Page, key: string) => page.keyboard.press(`Control+${key}`);

const commentOpen = (page: Page, name: string) =>
  pane(page, name).locator('.file-editor-comment .cm-content');

const terminal = (page: Page) => page.locator('.terminal-host');

const splitSize = (page: Page) =>
  page
    .locator('.code-panes')
    .evaluate((panes: HTMLElement) => panes.style.getPropertyValue('--code-split-size'));

test('Ctrl-H and Ctrl-L, Ctrl-W and its letters, and the leader keys move focus', async ({
  page,
  openSplit,
}) => {
  await openSplit();
  await keys(page, ' |');
  await inPane(page, 'second');
  await ctrl(page, 'h');
  await inPane(page, 'first');
  await ctrl(page, 'l');
  await inPane(page, 'second');

  await ctrl(page, 'w');
  await page.keyboard.press('h');
  await inPane(page, 'first');
  await ctrl(page, 'w');
  await page.keyboard.press('w');
  await inPane(page, 'second');
  await ctrl(page, 'w');
  await ctrl(page, 'w');
  await inPane(page, 'first');
  await keys(page, ' ww');
  await inPane(page, 'second');

  // From the first pane, left goes on to the tree, as Ctrl-H always has here.
  await ctrl(page, 'h');
  await inPane(page, 'first');
  await ctrl(page, 'w');
  await page.keyboard.press('h');
  await expect.poll(() => page.evaluate('window.wentToTree')).toBe(true);
  // It didn't also move the cursor, as `h` would.
  expect(await pane(page, 'first').locator('.code-status').textContent()).toContain('Col 1');
});

test('resizing disables editor Vim and pane keys without changing the desktop preference', async ({
  page,
  openSplit,
}) => {
  await openSplit();
  await keys(page, ' |');
  await inPane(page, 'second');
  await page.setViewportSize({ width: 760, height: 800 });
  await expect(page.locator('.file-editor[data-vim]')).toHaveCount(0);
  await page.keyboard.type('hjkl ');
  expect(await textOf(page, 'second')).toContain('hjkl ');
  await ctrl(page, 'h');
  expect(await focused(page)).toBe('second');
  await ctrl(page, 'k');
  expect(await focused(page)).toBe('second');
  await page.keyboard.press('Escape');
  expect(await pane(page, 'second').locator('.file-editor').getAttribute('data-vim')).toBeNull();
  expect(await savedVim(page)).toBe(true);

  await page.setViewportSize({ width: 761, height: 800 });
  await expect(page.locator('.file-editor[data-vim]').first()).toBeAttached();
  await page.keyboard.press('Escape');
  await ctrl(page, 'h');
  await inPane(page, 'first');
  await ctrl(page, 'l');
  await inPane(page, 'second');
});

test('closing: :q takes the pane and keeps the tab, and with no split the tab', async ({
  page,
  openSplit,
}) => {
  await openSplit();

  const tabs = page.locator('.code-tab');

  await ex(page, 'vs src/b.ts');
  await inPane(page, 'second');
  await showsFile(page, 'second', 'src/b.ts');
  expect(await tabs.count()).toBe(2);

  await ex(page, 'q');
  await expect(panes(page)).toHaveCount(1);
  await inPane(page, 'first');
  expect(await tabs.count()).toBe(2);
  expect(await pane(page, 'first').locator('.code-status-path').textContent()).toBe('src/a.ts');

  // Closing the first leaves the second's file, in the only pane there is.
  await keys(page, ' wv');
  await inPane(page, 'second');
  await ex(page, 'e src/b.ts');
  await showsFile(page, 'second', 'src/b.ts');
  await ctrl(page, 'h');
  await inPane(page, 'first');
  await keys(page, ' wd');
  await expect(panes(page)).toHaveCount(1);
  await showsFile(page, 'first', 'src/b.ts');
  await inPane(page, 'first');

  await ex(page, 'q');
  await expect(tabs).toHaveCount(1);
  await showsFile(page, 'first', 'src/a.ts');
});

test('commenting works in either pane, and a shared file’s comment moves once', async ({
  page,
  openSplit,
}) => {
  await openSplit();

  const card = (name: string) => pane(page, name).locator('.file-editor-comment');

  await ex(page, 'vs');
  await inPane(page, 'second');

  // In one pane's box, with both showing the comment once it's added.
  await page.keyboard.press('j');
  await ex(page, 'comment why this?');
  await expect(card('second')).toBeAttached();
  await expect(card('first')).toBeAttached();

  // A line added above in the first pane moves the comment down one, not two.
  await ctrl(page, 'h');
  await inPane(page, 'first');
  await keys(page, 'ggOnew');
  await page.keyboard.press('Escape');
  await expect(card('first')).toContainText('src/a.ts:3');
  await expect(card('second')).toContainText('src/a.ts:3');

  // The box only opens in the pane that asked, and closing it there isn't the other's problem.
  await keys(page, 'gCC');
  await expect(commentOpen(page, 'first')).toBeAttached();
  expect(await commentOpen(page, 'second').count()).toBe(0);
});

test('a right click works on the pane it’s in, even without the keys', async ({
  page,
  openSplit,
}) => {
  await openSplit();
  await ex(page, 'vs src/b.ts');
  await inPane(page, 'second');
  await showsFile(page, 'second', 'src/b.ts');

  await rightClick(page, 1, '[data-pane="first"] .cm-line');
  await expect(page.locator('[role="menuitem"]').first()).toBeVisible();
  await page.locator('[role="menuitem"]').filter({ hasText: 'Comment on' }).first().click();
  await expect(commentOpen(page, 'first')).toBeAttached();
  expect(await commentOpen(page, 'second').count()).toBe(0);
});

test('a box being written goes to the other pane if its own closes', async ({
  page,
  openSplit,
}) => {
  await openSplit();
  await ex(page, 'vs');
  await inPane(page, 'second');
  await keys(page, 'gCC');
  await expect(commentOpen(page, 'second')).toBeAttached();
  await pane(page, 'second').locator('.code-status button[aria-label="Close this pane"]').click();
  await expect(panes(page)).toHaveCount(1);
  await expect(commentOpen(page, 'first')).toBeAttached();
});

test('with editing off both panes read, comment and run, and neither changes anything', async ({
  page,
  openSplit,
}) => {
  const typed = await openSplit('?read-only');

  await ex(page, 'vs');
  await inPane(page, 'second');
  await keys(page, 'dd');
  expect(await textOf(page, 'second')).toMatch(/^const one/);
  expect(await textOf(page, 'first')).toMatch(/^const one/);
  expect(await pane(page, 'first').locator('.code-status').textContent()).toContain('Read-only');

  await ex(page, 'comment read this');
  await expect(pane(page, 'first').locator('.file-editor-comment')).toBeAttached();

  await ex(page, 'e src/a.test.ts');
  await showsFile(page, 'second', 'src/a.test.ts');
  await keys(page, ' tt');
  await expect.poll(() => typed.length).toBe(1);
  expect(typed[0]).toBe('\u0015bun test ./src/a.test.ts\r');
});

test('the split, its files and its size come back, and a phone just has the one', async ({
  page,
  openSplit,
}) => {
  await openSplit();
  await ex(page, 'vs src/b.ts');
  await inPane(page, 'second');
  await showsFile(page, 'second', 'src/b.ts');

  await page.locator('.code-panes [role="separator"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => splitSize(page)).not.toBe('50%');

  const size = await splitSize(page);

  await page.goto(new URL('?', page.url()).href);
  await ready(page);
  await showsFile(page, 'second', 'src/b.ts');
  expect(await splitSize(page)).toBe(size);

  await page.goto(new URL('?phone', page.url()).href);
  await ready(page);
  expect(await panes(page).count()).toBe(1);
  await page.keyboard.press(' ');
  await drawn(page);
  expect(await whichKey(page).allTextContents()).not.toContain('|');
});

test('Space f t and Ctrl-/ show the terminal beside the file and hide it again', async ({
  page,
  openSplit,
}) => {
  const typed = await openSplit();

  await keys(page, ' ft');
  await expect(pane(page, 'second').locator('.terminal-host')).toBeAttached();
  await expect(terminal(page)).toBeFocused();
  await expect(page.locator('.code-panes')).toHaveAttribute('data-direction', 'below');

  // The shell has Escape, and Ctrl-K only goes up since there's a pane there.
  await ctrl(page, 'k');
  await inPane(page, 'first');
  await ctrl(page, 'j');
  await expect(terminal(page)).toBeFocused();

  await ctrl(page, '/');
  await expect(panes(page)).toHaveCount(1);
  await inPane(page, 'first');

  await ctrl(page, '/');
  await expect(pane(page, 'second').locator('.terminal-host')).toBeAttached();
  await pane(page, 'second').locator('button[aria-label="Hide terminal"]').click();
  await expect(panes(page)).toHaveCount(1);

  expect(typed).toEqual([]);
});

test('the terminal sits in for a second file, which comes back', async ({ page, openSplit }) => {
  await openSplit();
  await ex(page, 'vs src/b.ts');
  await inPane(page, 'second');
  await showsFile(page, 'second', 'src/b.ts');
  await keys(page, ' ft');
  await expect(pane(page, 'second').locator('.terminal-host')).toBeAttached();
  await ctrl(page, '/');
  await showsFile(page, 'second', 'src/b.ts');
  await inPane(page, 'first');
});

test('Space t r types the test under the cursor, quoted, and keeps the keys here', async ({
  page,
  openSplit,
}) => {
  const typed = await openSplit();

  await ex(page, 'e src/a.test.ts');
  await showsFile(page, 'first', 'src/a.test.ts');

  // Nothing runs until it's asked for.
  expect(typed).toEqual([]);

  await keys(page, 'jj');
  await keys(page, ' tr');
  await expect(pane(page, 'second').locator('.terminal-host')).toBeAttached();
  await expect.poll(() => typed.length).toBe(1);

  expect(typed[0]).toBe(`\u0015bun test ./src/a.test.ts -t 'adding it'\\''s right$'\r`);
  expect(await focused(page)).toBe('first');

  // With the terminal open, again goes straight there, and the file's own key runs it all.
  await keys(page, ' tt');
  await expect.poll(() => typed.length).toBe(2);
  expect(typed[1]).toBe('\u0015bun test ./src/a.test.ts\r');
  expect(await focused(page)).toBe('first');
});

test('with no test or no way to run one it says so and types nothing', async ({
  page,
  openSplit,
}) => {
  const typed = await openSplit();
  const position = page.locator('.code-status-position');

  await keys(page, ' tr');
  await expect(position).toContainText('No test around');
  await keys(page, ' tt');
  await expect(position).toContainText('isn’t a test file');
  expect(typed).toEqual([]);
});

test('Space r t lists the project’s tasks and types only what’s picked', async ({
  page,
  openSplit,
}) => {
  const typed = await openSplit();
  const rows = page.locator('.finder-row');

  await keys(page, ' rt');
  await expect(rows).toHaveText(['bun run build', "bun run 'a b'", 'make all']);
  expect(typed).toEqual([]);

  await page.keyboard.type('make');
  await expect(rows).toHaveCount(1);
  await page.keyboard.press('Enter');
  await expect.poll(() => typed.length).toBe(1);
  expect(typed[0]).toBe('\u0015make all\r');

  await expect(page.locator('[data-pane="second"] .terminal-host')).toBeAttached();
});

test('with Vim off Ctrl-/ still toggles a code comment, and the terminal is on the button', async ({
  page,
  openSplit,
}) => {
  const typed = await openSplit('?vim=off');

  await ctrl(page, '/');
  await expect.poll(() => textOf(page, 'first')).toMatch(/^\/\/ const one/);
  expect(await panes(page).count()).toBe(1);

  await page.locator('.code-status button[aria-label="Terminal beside the file"]').click();
  await expect(page.locator('[data-pane="second"] .terminal-host')).toBeAttached();
  expect(typed).toEqual([]);
});
