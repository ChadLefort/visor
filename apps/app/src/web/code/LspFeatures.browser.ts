// In a real browser, with TypeScript's own server over the language server's stream: symbols,
// problems, highlights, hints, imports, renames and their undo, two panes, and Copilot's stand-in.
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
import { lspProject, watchStream } from './lsp-project.fixture';

const APP = `import { zeta, alpha } from './other';

export function total(values: number[], start = 0) {
  let sum = start;
  for (const value of values) sum += value;
  return sum;
}

const wrong: string = 1;

console.log(alpha, zeta, wrong, total([1], 2));
`;

const OTHER = `export const alpha = 1;\nexport const zeta = 2;\nexport function totally() {}\n`;

// In the program but not in the Code view's list, as anything Git ignores would be.
const SECRET = `export function totalSecret() {}\n`;

const USER = `import { total } from './app';\n\nexport const used = total([1]);\n`;

type Project = Awaited<ReturnType<typeof lspProject>> & Awaited<ReturnType<typeof watchStream>>;

type LspOptions = { readOnly?: boolean; twice?: boolean; copilot?: boolean };

const content = (page: Page) => page.locator('.cm-content');

const test = base.extend<{ openLsp: (options?: LspOptions) => Promise<Project> }>({
  openLsp: async ({ page, openFixture }, use) => {
    const projects: Awaited<ReturnType<typeof lspProject>>[] = [];

    await use(async ({ readOnly = false, twice = false, copilot = false } = {}) => {
      const project = await lspProject({
        files: {
          'src/app.ts': APP,
          'src/other.ts': OTHER,
          'src/secret.ts': SECRET,
          'src/user.ts': USER,
        },
        listed: ['src/app.ts', 'src/other.ts', 'src/user.ts'],
        copilot,
      });

      projects.push(project);

      const stream = await watchStream(page);

      await fakeBackend(page, project.handleRequest);
      await openFixture(new URL('./LspFeatures.fixture.tsx', import.meta.url), {
        search: `?${new URLSearchParams({
          folder: project.folder,
          ...(readOnly ? { 'read-only': '' } : {}),
          ...(twice ? { twice: '' } : {}),
        })}`,
      });
      // The error's mark means the server's up and has read the file. Reading doesn't start one.
      await expect(
        page.locator(readOnly ? '.cm-content' : '.cm-lintRange-error').first(),
      ).toBeAttached();
      await content(page).first().focus();

      return { ...project, ...stream };
    });

    await Promise.all(projects.map((project) => project.close()));
  },
});

const rows = (page: Page, expected: string[]) =>
  expect(page.locator('.finder-row .finder-text')).toHaveText(expected);

const cursorLine = (page: Page) => page.locator('.cm-activeLine').first();

const texts = (page: Page, selector: string) => page.locator(selector).allTextContents();

const status = (page: Page) => page.locator('.code-status');

const asked = (sent: string[], method: string) => sent.filter((name) => name === method).length;

test('gO lists this file’s symbols, filters them and goes to one, as a jump', async ({
  page,
  openLsp,
}) => {
  await openLsp();
  await keys(page, 'gO');
  await rows(page, ['function total', 'variable wrong']);

  await page.keyboard.type('wrong');
  await rows(page, ['variable wrong']);
  await page.keyboard.press('Enter');
  await expect(cursorLine(page)).toHaveText(/^const wrong/);

  // Back in the file for Vim's keys, where Ctrl-O returns to where it left from.
  await expect(content(page)).toBeFocused();
  expect(await page.locator('[role="dialog"]').count()).toBe(0);

  await page.keyboard.press('Control+o');
  await expect(cursorLine(page)).toHaveText(/^import/);
});

test('Space s s opens the same list', async ({ page, openLsp }) => {
  await openLsp();
  await typeSequence(page, ' ss');
  await rows(page, ['function total', 'variable wrong']);
});

test('Space s S searches the project and leaves out what Code doesn’t list', async ({
  page,
  openLsp,
}) => {
  await openLsp();
  await typeSequence(page, ' sS');
  await page.keyboard.type('total');

  await rows(page, ['function total', 'function totally']);

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate('window.opened')).toContain('src/other.ts:3');
});

test('Space x x lists this file’s problems and goes to one', async ({ page, openLsp }) => {
  await openLsp();
  await typeSequence(page, ' xx');

  await rows(page, ["error TS2322: Type 'number' is not assignable to type 'string'."]);
  expect(await texts(page, '.finder-text[data-tone="danger"] mark')).toEqual(['error']);
  expect((await texts(page, '.finder-preview-message'))[0]).toContain('is not assignable');

  await page.keyboard.press('Enter');
  await expect(cursorLine(page)).toHaveText(/^const wrong/);
});

test('other uses of the symbol light up where the cursor settles, and typing asks for nothing', async ({
  page,
  openLsp,
}) => {
  // The page's clock, so the pause before an ask can be run out at once.
  await page.clock.install();

  const { sent } = await openLsp();
  const uses = page.locator('.cm-lsp-use, .cm-lsp-use-write');
  const highlights = () => asked(sent, 'textDocument/documentHighlight');

  // Onto `sum`, whose declaration and `+=` write and whose `return` reads.
  await keys(page, 'jjjww');
  expect((await cursorLine(page).textContent())?.trim()).toBe('let sum = start;');
  await expect(uses).toHaveText(['sum', 'sum', 'sum']);
  await expect(page.locator('.cm-lsp-use-write')).toHaveCount(2);

  const before = highlights();

  // Into the middle of the same name asks nothing new, and they stay.
  await page.keyboard.press('l');
  await page.clock.runFor(300);
  await backendCaughtUp(page);
  expect(highlights()).toBe(before);
  expect(await uses.count()).toBe(3);

  // Typing drops them at once and asks nothing while it goes on.
  await page.keyboard.press('a');
  await page.keyboard.type('xyz');
  expect(await uses.count()).toBe(0);
  await page.clock.runFor(300);
  await backendCaughtUp(page);
  expect(highlights()).toBe(before);
  await page.keyboard.press('Escape');
});

test('a reply about where the cursor was doesn’t land after it moves on', async ({
  page,
  openLsp,
}) => {
  const { hold, sent, answerArrives } = await openLsp();
  const moved = Promise.withResolvers<void>();

  // Held until the cursor has moved on.
  hold.method = 'textDocument/documentHighlight';
  hold.until = moved.promise;

  const answered = answerArrives(hold);

  await keys(page, 'jjjww');
  expect((await cursorLine(page).textContent())?.trim()).toBe('let sum = start;');
  await expect.poll(() => sent).toContain('textDocument/documentHighlight');

  // Off any name, so nothing new is asked, while the reply's still on its way.
  await page.keyboard.press('$');
  await page.keyboard.press('j');
  await page.keyboard.press('0');
  await page.keyboard.press('^');
  moved.resolve();
  await answered;
  expect(await page.locator('.cm-lsp-use-write').count()).toBe(0);
});

const HintsSchema = z.object({ state: z.object({ inlayHints: z.boolean() }) });

const hintsOn = async (page: Page) => {
  const saved = await page.evaluate(() => localStorage.getItem('visor:editor:settings'));

  return HintsSchema.parse(JSON.parse(saved ?? 'null')).state.inlayHints;
};

test('Space u h turns inlay hints on and off, and with them off nothing’s asked', async ({
  page,
  openLsp,
}) => {
  // The page's clock, so the pause before an ask can be run out at once.
  await page.clock.install();

  const { sent } = await openLsp();
  const hints = page.locator('.cm-inlay-hint');

  await page.clock.runFor(600);
  await backendCaughtUp(page);
  expect(sent).not.toContain('textDocument/inlayHint');
  expect(await hints.count()).toBe(0);

  await typeSequence(page, ' uh');
  await expect(hints.first()).toBeAttached();
  expect((await hints.allTextContents()).join('|')).toContain('start:');
  expect(await hintsOn(page)).toBe(true);

  await typeSequence(page, ' uh');
  await expect(hints).toHaveCount(0);
  expect(await hintsOn(page)).toBe(false);
});

test('Space c o organizes imports in place, and says so when there’s nothing to do', async ({
  page,
  openLsp,
}) => {
  await openLsp();

  const firstLine = page.locator('.cm-line').first();

  expect(await firstLine.textContent()).toBe("import { zeta, alpha } from './other';");

  await typeSequence(page, ' co');
  await expect(firstLine).toHaveText("import { alpha, zeta } from './other';");
  await expect(status(page)).toContainText('Imports organized');

  await typeSequence(page, ' co');
  await expect(status(page)).toContainText('already organized');
});

test('with editing off nothing starts until asked, then finding your way works', async ({
  page,
  openLsp,
}) => {
  // The page's clock, so the pause before anything starts can be run out at once.
  await page.clock.install();

  const { sessions } = await openLsp({ readOnly: true });

  await page.clock.runFor(500);
  await backendCaughtUp(page);
  expect(sessions.size()).toBe(0);

  await keys(page, 'gO');
  await expect.poll(() => sessions.size()).toBe(1);
  await expect(page.locator('.finder-row').first()).toBeAttached();
});

// `total`, where it's declared, which also changes the file importing it.
const askRename = async (page: Page) => {
  await keys(page, 'jjww');
  await typeSequence(page, ' cr');
  await expect(page.locator('.cm-rename-box input')).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await page.keyboard.type('amount');
  await page.keyboard.press('Enter');
};

const renameAcrossFiles = async (page: Page, { onDisk }: Project) => {
  await askRename(page);
  await expect(status(page)).toContainText('Renamed in 2 files');
  expect(await onDisk('src/user.ts')).toContain('{ amount }');
  expect(await onDisk('src/app.ts')).toContain('function amount(');
};

const undoButton = (page: Page) =>
  page.locator('.code-status button').getByText('Undo', { exact: true });

test('Space c u undoes a rename in every file, as one step here', async ({ page, openLsp }) => {
  const project = await openLsp();

  await renameAcrossFiles(page, project);
  expect(await undoButton(page).count()).toBe(1);

  await typeSequence(page, ' cu');
  await expect.poll(() => project.onDisk('src/user.ts')).toBe(USER);
  await expect.poll(() => project.onDisk('src/app.ts')).toBe(APP);
  await expect(status(page)).toContainText('Undone');
  expect(await undoButton(page).count()).toBe(0);
});

test('a file changed since is named, and the rest is still undone', async ({ page, openLsp }) => {
  const project = await openLsp();

  await renameAcrossFiles(page, project);

  const changed = `${USER.replaceAll('total', 'amount')}// Someone else was here.\n`;

  await project.writeOnDisk('src/user.ts', changed);
  await undoButton(page).click();
  await expect(status(page)).toContainText('except in src/user.ts');
  expect(await project.onDisk('src/user.ts')).toBe(changed);
  expect(await project.onDisk('src/app.ts')).toBe(APP);
});

test('typing while the other files are written leaves nothing to undo it with', async ({
  page,
  openLsp,
}) => {
  const { holdSaves } = await openLsp();
  const saved = Promise.withResolvers<void>();

  holdSaves.wait = saved.promise;
  await askRename(page);
  await expect(content(page)).toContainText('function amount(');
  await page.keyboard.type('Otyped');
  await page.keyboard.press('Escape');
  saved.resolve();
  await expect(status(page)).toContainText('Renamed in 2 files');
  expect(await undoButton(page).count()).toBe(0);
  expect(await content(page).textContent()).toContain('typed');
});

test('any other edit ends the offer', async ({ page, openLsp }) => {
  const project = await openLsp();

  await renameAcrossFiles(page, project);
  await page.keyboard.press('x');
  await expect(undoButton(page)).toHaveCount(0);

  // Nor is the key on offer now.
  await typeSequence(page, ' cu');
  await page.keyboard.press('Escape');
  await expect(page.locator('.which-key')).toHaveCount(0);
  await backendCaughtUp(page);
  expect(await project.onDisk('src/user.ts')).toContain('{ amount }');
});

const focusPane = (page: Page, index: number) => content(page).nth(index).focus();

test('the same file in both panes is one document to the server, and each pane can ask it things', async ({
  page,
  openLsp,
}) => {
  const { sent } = await openLsp({ twice: true });

  await focusPane(page, 1);
  await expect(page.locator('.cm-lintRange-error')).toHaveCount(2);

  expect(asked(sent, 'textDocument/didOpen')).toBe(1);

  // A question from the second pane, about the text the first pane's edit moved.
  await focusPane(page, 0);
  await page.keyboard.type('Oconst added = 1;');
  await page.keyboard.press('Escape');
  // A hover drops its answer if the document changes on the way, so the edit reaches this pane
  // before it asks.
  await expect(content(page).nth(1)).toContainText('const added = 1;');
  await focusPane(page, 1);
  await page.keyboard.type('/total');
  await page.keyboard.press('Enter');
  // K only asks once the search has closed and the cursor's on the name, in the focused pane.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          document.activeElement?.closest('.cm-editor')?.querySelector('.cm-activeLine')
            ?.textContent ?? '',
      ),
    )
    .toContain('total');

  await page.keyboard.type('K');
  await expect(page.locator('.cm-tooltip').filter({ hasText: 'total' }).first()).toBeAttached();

  // It only went to the server once, for one document.
  await expect.poll(() => sent).toContain('textDocument/didChange');
  expect(asked(sent, 'textDocument/didOpen')).toBe(1);
});

test('a definition that answers after the keys went to the other pane opens nothing', async ({
  page,
  openLsp,
}) => {
  const { hold, sent, answerArrives } = await openLsp({ twice: true });

  await focusPane(page, 1);
  await expect(page.locator('.cm-lintRange-error')).toHaveCount(2);

  const moved = Promise.withResolvers<void>();

  hold.method = 'textDocument/definition';
  hold.until = moved.promise;

  const answered = answerArrives(hold);

  await keys(page, 'fagd');
  await expect.poll(() => sent).toContain('textDocument/definition');
  await focusPane(page, 0);
  moved.resolve();
  await answered;
  expect(await page.evaluate('window.opened')).toEqual([]);

  // Asked again from where the keys are, it goes.
  await focusPane(page, 1);
  await keys(page, 'gd');
  await expect.poll(() => page.evaluate('window.opened.length')).toBe(1);
});

test('Copilot’s suggestion shows while inserting, a word or all of it goes in, and Escape drops it', async ({
  page,
  openLsp,
}) => {
  const { sent } = await openLsp({ copilot: true });
  const ghost = async () => (await texts(page, '.cm-copilot-ghost')).join('');

  await keys(page, 'Gocon');
  await expect.poll(ghost).toBe('Suggested(1, 2)');
  // Told to the server a moment after it shows.
  await expect.poll(() => sent).toContain('textDocument/didShowCompletion');

  // Typing along keeps the rest.
  await page.keyboard.type('Sug');
  await expect.poll(ghost).toBe('gested(1, 2)');

  await page.keyboard.press('Alt+ArrowRight');
  await expect.poll(ghost).toBe('(1, 2)');
  await expect.poll(() => sent).toContain('textDocument/didPartiallyAcceptCompletion');

  await page.keyboard.press('Tab');
  await expect(cursorLine(page)).toHaveText('conSuggested(1, 2)');
  expect(await ghost()).toBe('');
  await expect.poll(() => sent).toContain('workspace/executeCommand');

  // Escape takes a new one away and still leaves insert mode, so x deletes rather than types.
  await page.keyboard.press('Enter');
  await page.keyboard.type('le');
  await expect.poll(ghost).toBe('Suggested(1, 2)');
  await page.keyboard.press('Escape');
  await expect.poll(ghost).toBe('');
  await page.keyboard.press('x');
  await expect(cursorLine(page)).toHaveText('l');
});
