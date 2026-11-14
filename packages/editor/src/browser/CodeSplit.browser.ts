// In a real browser: each pane is a CodeMirror editor with Vim, typed into as a person does.
import type { Page } from '@playwright/test';
import {
  backendCaughtUp,
  expect,
  fakeBackend,
  test,
  typeSequence,
} from '@visor/testing/browser.fixture';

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

// The code API, with what the page saved.
const codeBackend = () => {
  const saves: { path: string; text: string; revision?: string }[] = [];
  const written = new Map<string, unknown>();

  const handleRequest = async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/file' && request.method === 'POST') {
      const body = (await request.json()) as (typeof saves)[number];
      const saved = { ...body, size: 1, revision: `saved${saves.length + 1}` };

      saves.push(body);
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

    return undefined;
  };

  return { saves, handleRequest };
};

// A desktop's width, since a phone's hides the divider.
test.use({ viewport: { width: 1200, height: 800 } });

declare global {
  interface Window {
    focusLog?: string[];
  }
}

/**
 * Diagnostic for the focus a pane loses now and then: every focus change, every `focus()` and
 * `blur()` call with its stack, and any editor taken away or hidden, attached to a failed test.
 */
const recordFocus = () => {
  const log: string[] = [];

  const name = (node: unknown) =>
    node instanceof Element
      ? `${node.tagName.toLowerCase()}${node.className ? `.${String(node.className).split(' ').join('.')}` : ''}${node.closest('[data-pane]') ? `@${node.closest('[data-pane]')?.getAttribute('data-pane')}` : ''}${node.isConnected ? '' : ' (detached)'}`
      : String(node);

  const note = (line: string) => log.push(`${performance.now().toFixed(1)} ${line}`);

  window.focusLog = log;

  for (const type of ['focusin', 'focusout'])
    document.addEventListener(
      type,
      (event) => {
        const { target, relatedTarget } = event as FocusEvent;

        note(`${type} ${name(target)} related ${name(relatedTarget)}`);
        queueMicrotask(() => note(`  then active ${name(document.activeElement)}`));
      },
      true,
    );

  for (const method of ['focus', 'blur'] as const) {
    const original = HTMLElement.prototype[method];

    HTMLElement.prototype[method] = function (this: HTMLElement, ...args: unknown[]) {
      note(`${method}() on ${name(this)}\n${new Error().stack ?? ''}`);

      return Reflect.apply(original, this, args);
    };
  }

  new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.removedNodes)
        if (
          node instanceof Element &&
          (node.matches('.cm-content') || node.querySelector('.cm-content'))
        )
          note(`removed ${name(node)} holding an editor`);

      if (record.type === 'attributes' && record.target instanceof Element) {
        const target = record.target;

        if (
          target.querySelector('.cm-content') &&
          (target.hasAttribute('inert') || getComputedStyle(target).display === 'none')
        )
          note(`${record.attributeName} hid ${name(target)} holding an editor`);
      }
    }
  }).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['inert', 'style', 'class', 'hidden'],
  });
};

test.beforeEach(({ page }) => page.addInitScript(recordFocus));

test.afterEach(async ({ page }, testInfo) => {
  if (testInfo.status === testInfo.expectedStatus) return;

  const log = await page.evaluate(() => window.focusLog ?? []).catch(() => []);

  await testInfo.attach('focus log', { body: log.join('\n'), contentType: 'text/plain' });
});

const openSplit = async (page: Page, openFixture: (entry: URL) => Promise<void>) => {
  const backend = codeBackend();

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./CodeSplit.fixture.tsx', import.meta.url));
  await expect(page.locator('[data-commands-ready]')).toBeAttached();

  return backend;
};

// Ready to type: the shared editor fixture focuses explicitly too, so only the test below rests on
// autofocus.
const openSplitFocused = async (page: Page, openFixture: (entry: URL) => Promise<void>) => {
  const backend = await openSplit(page, openFixture);

  await page.locator('.cm-content').focus();
  await expect(page.locator('.cm-content')).toBeFocused();

  return backend;
};

test('the editor takes focus as it opens', async ({ page, openFixture }) => {
  await openSplit(page, openFixture);
  await expect(page.locator('.cm-content')).toBeFocused();
});

const pane = (page: Page, name: string) => page.locator(`[data-pane="${name}"]`);

const content = (page: Page, name: string) => pane(page, name).locator('.cm-content');

// What a pane's editor shows, as its lines read.
const shows = (page: Page, name: string, text: RegExp | string) =>
  expect(content(page, name)).toHaveText(text, { useInnerText: true });

const holds = (page: Page, name: string, text: string) =>
  expect(content(page, name)).toContainText(text, { useInnerText: true });

const statusOf = (page: Page, name: string) => pane(page, name).locator('.code-status');

const fileIn = (page: Page, name: string) => pane(page, name).locator('.code-status-path');

const modeOf = (page: Page, name: string) => pane(page, name).locator('.file-editor');

const command = async (page: Page, text: string) => {
  await page.keyboard.type(`:${text}`);
  await page.keyboard.press('Enter');
};

const inPane = (page: Page, name: string) => expect(content(page, name)).toBeFocused();

const startsWith = (text: string) => new RegExp(`^${RegExp.escape(text)}`);

test(':vs opens the file beside itself, and edits in either pane show in both', async ({
  page,
  openFixture,
}) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'vs');
  await inPane(page, 'second');

  await expect(page.locator('[data-pane]')).toHaveCount(2);
  await expect(page.locator('.code-panes')).toHaveAttribute('data-direction', 'right');

  await page.keyboard.type('ix');
  await page.keyboard.press('Escape');
  await shows(page, 'first', startsWith('xconst one'));
  await shows(page, 'second', startsWith('xconst one'));

  // Back the other way, with each cursor its own.
  await page.keyboard.press('Control+h');
  await inPane(page, 'first');
  await typeSequence(page, 'jA');
  await page.keyboard.type('!');
  await page.keyboard.press('Escape');
  await holds(page, 'second', 'const two = 2;!');
  await holds(page, 'first', 'const two = 2;!');

  // The second pane's cursor stayed on the first line while the first pane moved down.
  await expect(statusOf(page, 'first')).toContainText('Ln 2');
  await expect(statusOf(page, 'second')).toContainText('Ln 1');

  // `u` takes back what was done in this pane, in both, and nothing of the other's.
  await page.keyboard.type('u');
  await expect(content(page, 'second')).not.toContainText('!', { useInnerText: true });
  await shows(page, 'first', startsWith('xconst one'));
});

test(':sp stacks them, and Ctrl-J and Ctrl-K are what go between', async ({
  page,
  openFixture,
}) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'sp');
  await inPane(page, 'second');

  await expect(page.locator('.code-panes')).toHaveAttribute('data-direction', 'below');

  await page.keyboard.press('Control+k');
  await inPane(page, 'first');
  await page.keyboard.press('Control+j');
  await inPane(page, 'second');
});

test('Ctrl-W stays Vim’s while typing, and the keys wait inside a command', async ({
  page,
  openFixture,
}) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'vs');
  await inPane(page, 'second');
  await page.keyboard.type('Aword');
  await page.keyboard.press('Control+w');
  await holds(page, 'second', 'const one = 1;');
  await expect(page.locator('[data-pane="second"] :focus')).toBeAttached();
  await page.keyboard.press('Escape');

  await command(page, 'vs');
  await expect(page.locator('.code-status-position').first()).not.toHaveText('');
  await expect(page.locator('[data-pane]')).toHaveCount(2);
});

test('tabs belong to the focused pane, and each pane opens its own file', async ({
  page,
  openFixture,
}) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'e src/b.ts');
  await expect(fileIn(page, 'first')).toHaveText('src/b.ts');
  await command(page, 'vs src/a.ts');
  await inPane(page, 'second');
  await expect(fileIn(page, 'second')).toHaveText('src/a.ts');

  await expect(fileIn(page, 'first')).toHaveText('src/b.ts');
  await expect(page.locator('.code-tab[aria-current]')).toContainText('a.ts');

  // The other pane's tab is marked, and moving focus moves which is current.
  await expect(page.locator('.code-tabs li[data-beside]')).toContainText('b.ts');

  await page.keyboard.press('Control+h');
  await inPane(page, 'first');
  await expect(page.locator('.code-tab[aria-current]')).toContainText('b.ts');

  // Moving along the tabs changes this pane and leaves the other.
  await page.keyboard.press('Control+l');
  await inPane(page, 'second');
  await command(page, 'e README.md');
  await expect(fileIn(page, 'second')).toHaveText('README.md');
  await expect(fileIn(page, 'first')).toHaveText('src/b.ts');

  await typeSequence(page, 'gT');
  await expect(fileIn(page, 'second')).not.toHaveText('README.md');
  await expect(fileIn(page, 'first')).toHaveText('src/b.ts');
});

test(':bd closes the tab, and every pane on it moves on', async ({ page, openFixture }) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'e src/b.ts');
  await expect(fileIn(page, 'first')).toHaveText('src/b.ts');
  await command(page, 'vs');
  await inPane(page, 'second');
  await expect(fileIn(page, 'second')).toHaveText('src/b.ts');

  await command(page, 'bd');
  await expect(page.locator('.code-tab')).toHaveCount(1);
  await expect(fileIn(page, 'first')).toHaveText('src/a.ts');
  await expect(fileIn(page, 'second')).toHaveText('src/a.ts');
});

test('Vim’s mode is each pane’s own, and typing only goes to the one with focus', async ({
  page,
  openFixture,
}) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'vs src/b.ts');
  await inPane(page, 'second');
  await expect(fileIn(page, 'second')).toHaveText('src/b.ts');

  await page.keyboard.press('Control+h');
  await inPane(page, 'first');
  await page.keyboard.type('i');
  await expect(modeOf(page, 'first')).toHaveAttribute('data-vim', 'insert');
  await expect(modeOf(page, 'second')).toHaveAttribute('data-vim', 'normal');

  // Across by focus, as Ctrl-H is the first pane's backspace while it's inserting.
  await content(page, 'second').focus();
  await inPane(page, 'second');
  await expect(modeOf(page, 'first')).toHaveAttribute('data-vim', 'insert');
  await expect(modeOf(page, 'second')).toHaveAttribute('data-vim', 'normal');

  // Normal mode here, whatever the other pane's doing: x deletes, and Tab doesn't indent.
  await page.keyboard.type('x');
  await shows(page, 'second', startsWith('onst b'));
  await page.keyboard.press('Tab');
  await shows(page, 'second', startsWith('onst b'));

  // Back in the first it carries on inserting, and one `u` takes it all back.
  await content(page, 'first').focus();
  await inPane(page, 'first');
  await page.keyboard.type('hi');
  await shows(page, 'first', startsWith('hi'));
  await page.keyboard.press('Escape');
  await page.keyboard.type('u');
  await shows(page, 'first', startsWith('const one'));

  // Closing the other pane leaves this one's mode alone.
  await page.keyboard.type('i');
  await page.keyboard.press('Control+w');
  await expect(modeOf(page, 'first')).toHaveAttribute('data-vim', 'insert');
  await statusOf(page, 'second').locator('button[aria-label="Close this pane"]').click();
  await expect(page.locator('[data-pane]')).toHaveCount(1);
});

test('dot in a pane repeats that pane’s own change, typing and all', async ({
  page,
  openFixture,
}) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'vs src/b.ts');
  await inPane(page, 'second');
  await expect(fileIn(page, 'second')).toHaveText('src/b.ts');
  await page.keyboard.type('cwB');
  await page.keyboard.press('Escape');
  await shows(page, 'second', startsWith('B b = 2;'));

  await page.keyboard.press('Control+h');
  await inPane(page, 'first');
  await page.keyboard.type('ix');
  await page.keyboard.press('Escape');
  await shows(page, 'first', startsWith('xconst one'));

  await page.keyboard.press('Control+l');
  await inPane(page, 'second');
  await page.keyboard.type('w.');
  await shows(page, 'second', startsWith('B B = 2;'));
});

test('saving from either pane saves one file, and both know it did', async ({
  page,
  openFixture,
}) => {
  const { saves } = await openSplitFocused(page, openFixture);

  await command(page, 'vs');
  await inPane(page, 'second');
  await page.keyboard.type('ix');
  await page.keyboard.press('Escape');
  await expect(statusOf(page, 'first')).toContainText('Unsaved');
  await expect(statusOf(page, 'second')).toContainText('Unsaved');

  await command(page, 'w');
  await expect.poll(() => saves.length).toBe(1);
  await expect(statusOf(page, 'first')).not.toContainText('Unsaved');
  await expect(statusOf(page, 'second')).not.toContainText('Unsaved');

  expect(saves[0]?.text.startsWith('xconst one')).toBe(true);
  expect(saves[0]?.revision).toBe('r-src/a.ts');
  await expect(statusOf(page, 'first')).not.toContainText('Changed on disk');

  // The other pane saves on top of that one, rather than looking like a conflict.
  await page.keyboard.press('Control+h');
  await inPane(page, 'first');
  await page.keyboard.type('iy');
  await page.keyboard.press('Escape');
  await command(page, 'w');
  await expect.poll(() => saves.length).toBe(2);

  expect(saves[1]?.text.startsWith('yxconst one')).toBe(true);
  expect(saves[1]?.revision).toBe('saved1');
});

test('autosave saves a shared file once, rather than conflict with itself', async ({
  page,
  openFixture,
}) => {
  // The page's clock, to run out autosave's wait again once the first save is in.
  await page.clock.install();

  const { saves } = await openSplitFocused(page, openFixture);

  await page.evaluate(`window.setAutosaveMode('delay')`);
  await command(page, 'vs');
  await page.keyboard.type('ix');
  await page.keyboard.press('Escape');
  await expect.poll(() => saves.length).toBe(1);
  await page.clock.runFor(1300);
  await backendCaughtUp(page);
  expect(saves).toHaveLength(1);
  await expect(statusOf(page, 'first')).not.toContainText('Overwrite');
  await expect(statusOf(page, 'second')).not.toContainText('Overwrite');
});

test('a pane left with unsaved edits leaves them with the other', async ({ page, openFixture }) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'vs');
  await inPane(page, 'second');
  await page.keyboard.type('ix');
  await page.keyboard.press('Escape');
  await command(page, 'q');
  await expect(page.locator('[data-pane]')).toHaveCount(1);
  await shows(page, 'first', startsWith('xconst one'));
  await command(page, 'e src/b.ts');
  await expect(fileIn(page, 'first')).toHaveText('src/b.ts');
  await command(page, 'e src/a.ts');
  await shows(page, 'first', startsWith('xconst one'));
});

test('one u undoes the first thing typed in a new pane', async ({ page, openFixture }) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'vs');
  await inPane(page, 'second');
  await page.keyboard.type('ihello');
  await page.keyboard.press('Escape');
  await shows(page, 'second', startsWith('helloconst one'));
  await page.keyboard.type('u');
  await shows(page, 'first', startsWith('const one'));
  await expect(statusOf(page, 'first')).not.toContainText('Unsaved');
});

test('a second pane on a file keeps its own place through a change on disk', async ({
  page,
  openFixture,
}) => {
  const { saves } = await openSplitFocused(page, openFixture);

  await command(page, 'vs');
  await inPane(page, 'second');
  await page.keyboard.type('G');
  await page.keyboard.press('Control+h');
  await inPane(page, 'first');

  // The first pane saves, and neither pane sees that as the file changing under it.
  await page.keyboard.type('ix');
  await page.keyboard.press('Escape');
  await command(page, 'w');
  await expect.poll(() => saves.length).toBe(1);
  await shows(page, 'second', startsWith('xconst one'));
  await expect(statusOf(page, 'second')).not.toContainText('Changed on disk');
  // Still on the last line, which is the empty one after the newline.
  await expect(pane(page, 'second').locator('.cm-activeLine')).toHaveText('');
});

const languageLoaded = (page: Page, name: string) =>
  expect(pane(page, name).locator('.cm-content[data-language]')).toBeAttached();

test('a tag edit Vim keeps to one name stays that way in the other pane', async ({
  page,
  openFixture,
}) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'e src/page.html');
  await shows(page, 'first', startsWith('<a>text'));
  await command(page, 'vs');
  await inPane(page, 'second');
  await languageLoaded(page, 'second');
  await languageLoaded(page, 'first');
  await page.keyboard.type('fa;ciwb');
  await page.keyboard.press('Escape');
  await shows(page, 'second', startsWith('<a>text</b> tail'));
  await shows(page, 'first', startsWith('<a>text</b> tail'));
});

test('a surround left waiting in one pane finishes there, not in the pane used since', async ({
  page,
  openFixture,
}) => {
  await openSplitFocused(page, openFixture);
  await command(page, 'e src/calls.ts');
  await shows(page, 'first', startsWith('run(first)'));
  await command(page, 'vs src/a.test.ts');
  await inPane(page, 'second');
  await shows(page, 'second', startsWith('describe('));

  await content(page, 'first').focus();
  await inPane(page, 'first');
  await typeSequence(page, 'fids');
  await content(page, 'second').focus();
  await inPane(page, 'second');
  await page.keyboard.type("f'ds");
  await content(page, 'first').focus();
  await inPane(page, 'first');
  await page.keyboard.type(')');
  await shows(page, 'first', startsWith('runfirst;'));
  await shows(page, 'second', startsWith("describe('adding'"));
});
