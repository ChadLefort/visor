// In a real browser, with TypeScript's own server: the symbol panel, breadcrumbs, calls and the
// selection that grows by what the server knows.
import type { Page } from '@playwright/test';
import {
  backendCaughtUp,
  expect,
  fakeBackend,
  test as base,
  typeSequence,
} from '@visor/testing/browser.fixture';
import * as z from 'zod';

import { keys } from './code-editor-page.fixture';
import { lspProject } from './lsp-project.fixture';

const APP = `import { helper, secret } from './other';

export class Box {
  size = 1;
  grow(by: number) {
    const local = by + 1;
    return this.size + helper(local);
  }
}

export const handler = (value: number) => {
  return outer(value);
};

export function outer(value: number) {
  return helper(value) + secret();
}

console.log(handler(1));
`;

const OTHER = `export function helper(n: number) {\n  return n;\n}\nexport function secret() {\n  return 1;\n}\nexport const useOuter = () => outerCaller();\nimport { outer } from './app';\nfunction outerCaller() {\n  return outer(2);\n}\n`;

// In the program but not in the Code view's list, as anything Git ignores would be.
const UNLISTED = `import { outer } from './app';\nexport function hidden() {\n  return outer(3);\n}\n`;

type Project = Awaited<ReturnType<typeof lspProject>>;

type NavigationOptions = {
  readOnly?: boolean;
  path?: string;
  /** With the symbol panel open, as a setting another window chose. */
  map?: boolean;
};

// Changes one of the editor's settings as another window would, keeping the rest.
const chooseSetting = (page: Page, name: string, on: boolean) =>
  page.evaluate(
    ({ name, on }) => {
      const key = 'visor:editor:settings';
      const kept = JSON.parse(localStorage.getItem(key) ?? '{"state":{},"version":1}');

      localStorage.setItem(key, JSON.stringify({ ...kept, state: { ...kept.state, [name]: on } }));
    },
    { name, on },
  );

const content = (page: Page) => page.locator('.cm-content');

const reload = async (page: Page) => {
  await page.reload();
  await expect(content(page)).toBeAttached();
};

const test = base.extend<{ openNavigation: (options?: NavigationOptions) => Promise<Project> }>({
  openNavigation: async ({ page, openFixture }, use) => {
    const projects: Project[] = [];

    await use(async ({ readOnly = false, path = 'src/app.ts', map = false } = {}) => {
      const project = await lspProject({
        files: {
          'src/app.ts': APP,
          'src/other.ts': OTHER,
          'src/unlisted.ts': UNLISTED,
          'notes.md': '# Notes\n',
        },
        listed: ['src/app.ts', 'src/other.ts', 'notes.md'],
      });

      projects.push(project);
      await fakeBackend(page, project.handleRequest);
      await openFixture(new URL('./CodeNavigation.fixture.tsx', import.meta.url), {
        search: `?${new URLSearchParams({ folder: project.folder, path, ...(readOnly ? { 'read-only': '' } : {}) })}`,
      });
      await expect(content(page)).toBeAttached();

      if (map) {
        await chooseSetting(page, 'symbolMap', true);
        await reload(page);
      }

      await content(page).focus();

      return project;
    });

    await Promise.all(projects.map((project) => project.close()));
  },
});

const ROW_NAMES = '.symbol-row .symbol-name';
const ACTIVE = '.symbol-row[data-active] .symbol-name';
const ALL_SYMBOLS = ['Box', 'size', 'grow', 'handler', 'outer'];

const listIs = (page: Page, selector: string, expected: string[]) =>
  expect(page.locator(selector)).toHaveText(expected);

const cursorLine = (page: Page) => page.locator('.cm-activeLine');

const cursorAt = async (page: Page) => (await cursorLine(page).textContent()) ?? '';

const texts = (page: Page, selector: string) => page.locator(selector).allTextContents();

const selected = (page: Page) => page.evaluate('window.selectedText()');

const asked = (sent: string[], method: string) => sent.filter((name) => name === method).length;

const SymbolMapSchema = z.object({ state: z.object({ symbolMap: z.boolean() }) });

test('the panel lists what’s in the file, nested, and follows the cursor', async ({
  page,
  openNavigation,
}) => {
  await openNavigation({ map: true });
  // Imports and what's local to a function stay out; a function kept in a variable stays in.
  await listIs(page, ROW_NAMES, ALL_SYMBOLS);
  expect(
    await page
      .locator('.symbol-row')
      .evaluateAll((rows) =>
        rows.map((row) =>
          [
            row.getAttribute('aria-level'),
            row.querySelector<HTMLElement>('.symbol-icon')?.dataset.tone,
          ].join(),
        ),
      ),
  ).toEqual(['1,type', '2,value', '2,function', '1,function', '1,function']);

  await keys(page, 'jjjj');
  expect((await cursorAt(page)).trim()).toBe('grow(by: number) {');
  await listIs(page, ACTIVE, ['grow']);
  expect((await texts(page, '.symbol-breadcrumbs .breadcrumb-name')).join('>')).toBe('Box>grow');

  await keys(page, 'G');
  await listIs(page, ACTIVE, []);
  await keys(page, 'gg');
  await keys(page, '10j');
  await expect(cursorLine(page)).toHaveText(/^export const handler/);
  await listIs(page, ACTIVE, ['handler']);
});

test('clicking a row goes there, as a jump, and back in the code for Vim’s keys', async ({
  page,
  openNavigation,
}) => {
  await openNavigation({ map: true });
  await listIs(page, ROW_NAMES, ALL_SYMBOLS);
  await page.locator('.symbol-row').filter({ hasText: 'outer' }).click();
  await expect(cursorLine(page)).toHaveText(/^export function outer/);
  await expect(content(page)).toBeFocused();

  await page.keyboard.press('Control+o');
  await expect(cursorLine(page)).toHaveText(/^import/);
});

test('the list has its own keys: j, k, Enter, a filter, and Esc back to the code', async ({
  page,
  openNavigation,
}) => {
  await openNavigation({ map: true });
  await listIs(page, ROW_NAMES, ALL_SYMBOLS);

  const focusedRow = () =>
    page.evaluate(
      () => document.activeElement?.querySelector('.symbol-name')?.textContent ?? undefined,
    );

  await page.evaluate('window.focusSymbols()');
  await expect.poll(focusedRow).toBe('Box');
  await keys(page, 'jj');
  expect(await focusedRow()).toBe('grow');
  await page.keyboard.press('k');
  expect(await focusedRow()).toBe('size');

  // Closed, with the cursor's symbol showing on the row that holds it.
  await keys(page, 'kh');
  await listIs(page, ROW_NAMES, ['Box', 'handler', 'outer']);
  await keys(page, 'l');
  await listIs(page, ROW_NAMES, ALL_SYMBOLS);

  await keys(page, 'G');
  expect(await focusedRow()).toBe('outer');
  await page.keyboard.press('Enter');
  await expect(cursorLine(page)).toHaveText(/^export function outer/);

  // Its row catches up with the cursor a moment later, and that's the one focus goes to.
  await listIs(page, '.symbol-panel [data-active] .symbol-name', ['outer']);
  await page.evaluate('window.focusSymbols()');
  await expect.poll(focusedRow).toBe('outer');

  // A letter that isn't one of the list's starts a filter, with what it's inside kept.
  await keys(page, 'siz');
  await listIs(page, ROW_NAMES, ['Box', 'size']);
  await page.keyboard.press('Enter');
  await expect(cursorLine(page)).toHaveText(/^\s*size/);
  await expect(content(page)).toBeFocused();

  await page.evaluate('window.focusSymbols()');
  await page.keyboard.press('Escape');
  await expect(content(page)).toBeFocused();
  await expect(page.locator('.symbol-panel')).toBeAttached();
});

test('Space c s opens and closes it, from the code and from the list', async ({
  page,
  openNavigation,
}) => {
  await openNavigation();

  const panel = page.locator('.symbol-panel');

  expect(await panel.count()).toBe(0);
  await typeSequence(page, ' cs');
  await listIs(page, ROW_NAMES, ALL_SYMBOLS);

  const saved = await page.evaluate(() => localStorage.getItem('visor:editor:settings'));

  expect(SymbolMapSchema.parse(JSON.parse(saved ?? 'null')).state.symbolMap).toBe(true);

  await page.evaluate('window.focusSymbols()');
  await expect(page.locator('.symbol-panel :focus')).toHaveCount(1);
  await typeSequence(page, ' cs');
  await expect(panel).toHaveCount(0);
});

test('edits refresh it after a pause, and typing asks for nothing until then', async ({
  page,
  openNavigation,
}) => {
  const { sent } = await openNavigation({ map: true });

  await listIs(page, ROW_NAMES, ALL_SYMBOLS);

  const symbols = () => asked(sent, 'textDocument/documentSymbol');
  const before = symbols();

  await page.keyboard.press('o');
  await page.keyboard.type('function added() {}');
  expect(symbols()).toBe(before);
  await page.keyboard.press('Escape');
  await listIs(page, ROW_NAMES, ['added', ...ALL_SYMBOLS]);
  expect(symbols()).toBeLessThan(before + 3);

  // Coming back to a document it's already read asks nothing.
  const after = symbols();

  await page.evaluate(`window.openPath('src/other.ts')`);
  await listIs(page, ROW_NAMES, ['helper', 'secret', 'useOuter', 'outerCaller']);
  await page.evaluate(`window.openPath('src/app.ts')`);
  await listIs(page, ROW_NAMES, ['added', ...ALL_SYMBOLS]);
  expect(symbols()).toBe(after + 1);
});

test('breadcrumbs name the path and the symbols, and take you to each', async ({
  page,
  openNavigation,
}) => {
  await openNavigation();

  const names = () => texts(page, '.breadcrumb-name');

  await keys(page, 'jjjjj');
  await expect.poll(async () => (await names()).join('>')).toBe('Box>grow');
  expect((await texts(page, '.breadcrumb-path')).join('/')).toBe('src/app.ts');

  await page.locator('.breadcrumb').filter({ hasText: /^Box$/ }).click();
  await expect(cursorLine(page)).toHaveText(/^export class Box/);
  await expect.poll(async () => (await names()).join('>')).toBe('Box');

  await page.locator('.breadcrumb-path').filter({ hasText: /^src$/ }).click();
  expect(await page.evaluate('window.revealed')).toEqual(['src']);
});

test('with breadcrumbs off and the panel shut, nothing asks for symbols', async ({
  page,
  openNavigation,
}) => {
  const { sent } = await openNavigation();

  // The first page's own ask is in before it goes, so nothing it sent counts after.
  await expect.poll(() => sent).toContain('textDocument/documentSymbol');
  await chooseSetting(page, 'breadcrumbs', false);
  // The page's clock from the reload on, so the pause before an ask can be run out at once.
  await page.clock.install();
  await reload(page);

  const before = asked(sent, 'textDocument/documentSymbol');

  await content(page).focus();
  await keys(page, 'jjj');
  await expect(cursorLine(page)).toHaveText(/^\s*size = 1;/);
  await page.clock.runFor(700);
  await backendCaughtUp(page);
  expect(await page.locator('.symbol-breadcrumbs').count()).toBe(0);
  expect(asked(sent, 'textDocument/documentSymbol')).toBe(before);
});

test('a file with no language server says so', async ({ page, openNavigation }) => {
  await openNavigation({ map: true, path: 'notes.md' });
  await listIs(page, '.symbol-note', ['No language server for this file']);
});

test('with editing off nothing starts until the panel opens, which works read-only', async ({
  page,
  openNavigation,
}) => {
  // The page's clock, so the pause before anything starts can be run out at once.
  await page.clock.install();

  const { sessions, sent } = await openNavigation({ readOnly: true });

  await page.clock.runFor(500);
  await backendCaughtUp(page);
  expect(sessions.size()).toBe(0);
  expect(sent).toEqual([]);
  expect(await page.locator('.breadcrumb-name').count()).toBe(0);

  await typeSequence(page, ' cs');
  await expect.poll(() => sessions.size()).toBe(1);
  await listIs(page, ROW_NAMES, ALL_SYMBOLS);
});

test('Space c h lists calls each way, leaves out what Code doesn’t list, and goes to one', async ({
  page,
  openNavigation,
}) => {
  await openNavigation();

  const rows = '.finder-row .finder-text';

  // Onto the name in `export function outer`.
  await keys(page, '14jww');
  await expect(cursorLine(page)).toHaveText(/^export function outer/);
  await keys(page, 'w');
  await typeSequence(page, ' ch');

  // src/unlisted.ts calls it too, and stays out.
  await listIs(page, rows, ['function handler', 'function outerCaller']);
  expect(await texts(page, '.finder-location')).toEqual(['src/app.ts:12', 'src/other.ts:10']);

  await page.keyboard.press('Tab');
  await listIs(page, rows, ['function helper', 'function secret']);
  expect(await page.locator('.segment[data-selected]').textContent()).toBe('Outgoing');

  await page.keyboard.press('Tab');
  await listIs(page, rows, ['function handler', 'function outerCaller']);
  await page.keyboard.press('Enter');
  await expect(cursorLine(page)).toContainText('return outer(value)');
});

test('Space c h on nothing callable, or one from outside the project, says so', async ({
  page,
  openNavigation,
}) => {
  await openNavigation();

  const status = page.locator('.code-status');

  await keys(page, 'j');
  await typeSequence(page, ' ch');
  await expect(status).toContainText('No function here');

  await keys(page, 'G');
  await keys(page, 'k');
  await expect(cursorLine(page)).toHaveText(/^console\.log/);
  await keys(page, 'w');
  await keys(page, 'w');
  await typeSequence(page, ' ch');
  await expect(status).toContainText('isn’t in this project');
});

const inVisual = async (page: Page) =>
  (await texts(page, '.vim-mode')).join().toLowerCase().includes('visual');

test('Alt-o grows the selection by what the server knows, and Alt-i takes it back', async ({
  page,
  openNavigation,
}) => {
  const { sent } = await openNavigation();

  await expect.poll(() => sent).toContain('textDocument/documentSymbol');
  await keys(page, '6jfh;');
  await expect(cursorLine(page)).toContainText('helper(local)');

  await typeSequence(page, ['Alt+o']);
  await expect.poll(() => selected(page)).toBe('helper');
  expect(sent).toContain('textDocument/selectionRange');
  await expect.poll(() => inVisual(page)).toBe(true);

  await typeSequence(page, ['Alt+o']);
  await expect.poll(() => selected(page)).toBe('helper(local)');
  await typeSequence(page, ['Alt+o']);
  await expect.poll(() => selected(page)).toBe('this.size + helper(local)');

  // Backspace is LazyVim's step back, while selecting.
  await page.keyboard.press('Backspace');
  await expect.poll(() => selected(page)).toBe('helper(local)');
  await typeSequence(page, ['Alt+i']);
  await expect.poll(() => selected(page)).toBe('helper');

  // Back to the cursor it started from, out of visual mode, and `y` of it would be the word.
  await typeSequence(page, ['Alt+i']);
  await expect.poll(() => selected(page)).toBe('');
  await expect.poll(() => inVisual(page)).toBe(false);

  await page.keyboard.press('Control+Space');
  await expect.poll(() => selected(page)).toBe('helper');
});

test('with editing off the selection uses the syntax tree rather than start a server', async ({
  page,
  openNavigation,
}) => {
  const { sessions } = await openNavigation({ readOnly: true });

  await keys(page, '6jfh;');
  await expect(cursorLine(page)).toContainText('helper(local)');
  await typeSequence(page, ['Alt+o']);
  await expect.poll(() => selected(page)).toBe('helper');
  await typeSequence(page, ['Alt+o']);
  await expect.poll(() => selected(page)).toMatch(/^helper\(local\)/);
  expect(sessions.size()).toBe(0);
});

test('Space c R starts a new server, and the file carries on with it', async ({
  page,
  openNavigation,
}) => {
  const { sent, sessions } = await openNavigation();

  await expect.poll(() => sent).toContain('textDocument/documentSymbol');
  expect(asked(sent, 'initialize')).toBe(1);

  await typeSequence(page, ' cR');
  await expect(page.locator('.code-status')).toContainText('restarted');
  expect(asked(sent, 'initialize')).toBe(2);
  expect(sessions.size()).toBe(1);

  await keys(page, 'jjjjj');
  await listIs(page, '.breadcrumb-name', ['Box', 'grow']);
});
