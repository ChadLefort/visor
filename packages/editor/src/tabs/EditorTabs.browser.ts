// In a real browser: each tab is a CodeMirror editor, driven through Vim's ex commands and keys.
import type { Page } from '@playwright/test';
import {
  backendCaughtUp,
  expect,
  fakeBackend,
  test,
  typeSequence,
} from '@visor/testing/browser.fixture';

type Save = { path: string; text: string; revision?: string };

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAEAQH/7yMK/gAAAABJRU5ErkJggg==';

const TEXTS: Record<string, string> = {
  'src/a.ts': 'const a = 1;\n',
  'src/b.ts': 'const b = 2;\n',
  'src/crlf.ts': 'const c = 3;\r\nconst d = 4;\r\n',
  'README.md':
    '# Hello\n\nSome **bold** words and [a link](src/b.ts).\n\n![photo](/etc/photo.png)\n',
  'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"></svg>\n',
};

// The code API's disk, with what the page saved to it.
const codeBackend = () => {
  const saves: Save[] = [];
  const state = { conflict: new Set<string>() };
  // What a save left on disk, which a later read gets, as it would from a real one.
  const disk = new Map<string, { text: string; revision: string }>();

  const save = async (request: Request) => {
    const body = (await request.json()) as Save;

    saves.push(body);

    if (state.conflict.has(body.path))
      return Response.json({ error: 'This file changed on disk.' }, { status: 409 });

    const revision = `saved${saves.length}`;

    disk.set(body.path, { text: body.text, revision });

    return Response.json({ ...body, size: body.text.length, revision });
  };

  const read = (url: URL) => {
    const path = url.searchParams.get('path') ?? '';

    // A file that's changed on disk reads back as a later revision.
    if (state.conflict.has(path))
      return Response.json({ path, size: 1, text: TEXTS[path] ?? '', revision: 'r-disk' });

    const { text, revision } = disk.get(path) ?? { text: TEXTS[path] ?? '', revision: `r-${path}` };

    return Response.json({ path, size: 1, text, revision });
  };

  const handleRequest = (request: Request) => {
    const url = new URL(request.url);

    if (url.pathname === '/api/code/file')
      return request.method === 'POST' ? save(request) : read(url);

    if (url.pathname === '/api/code/tree')
      return Response.json({
        files: [...Object.keys(TEXTS), 'logo.png'].map((path) => ({ path })),
        truncated: false,
      });

    if (url.pathname === '/api/code/image')
      return new Response(Buffer.from(PIXEL, 'base64'), {
        headers: { 'content-type': 'image/png' },
      });

    return undefined;
  };

  return { saves, state, handleRequest };
};

const openTabs = async (page: Page, openFixture: (entry: URL) => Promise<void>) => {
  const backend = codeBackend();

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./EditorTabs.fixture.tsx', import.meta.url));
  await expect(page.locator('.cm-content')).toBeAttached();

  return backend;
};

const ex = async (page: Page, command: string) => {
  await page.keyboard.type(`:${command}`);
  await page.keyboard.press('Enter');
};

const tabs = (page: Page) => page.locator('.code-tabs li');

const tabNames = (page: Page) =>
  tabs(page).evaluateAll((items) =>
    items.map((tab) => tab.querySelector<HTMLElement>('.code-tab-name')?.title),
  );

const expectTabs = (page: Page, expected: string[]) =>
  expect.poll(() => tabNames(page)).toEqual(expected);

// The file's editor shows, with the keys in it.
const showing = async (page: Page, path: string) => {
  await expect(page.locator(`[aria-label="Editing ${path}"]`)).toBeAttached();
  await page.locator('.cm-content').focus();
  await expect(page.locator('.cm-content')).toBeFocused();
};

const showFile = (page: Page, path: string) =>
  page.evaluate(`window.showFile(${JSON.stringify(path)})`);

const edit = async (page: Page, path: string, typed: string) => {
  await showFile(page, path);
  await showing(page, path);
  await page.keyboard.type(`O${typed}`);
  await page.keyboard.press('Escape');
};

const status = (page: Page) => page.locator('.code-status');

const dots = (page: Page) => page.locator('.code-tab-dirty');

// A real right click on a tab, just inside its start.
const rightClickTab = async (page: Page, index: number) => {
  const tab = tabs(page).nth(index);
  const box = await tab.boundingBox();

  await tab.click({ button: 'right', position: { x: 20, y: (box?.height ?? 0) / 2 } });
  await expect(page.locator('[role="menu"]')).toBeAttached();
};

const pick = (page: Page, label: string) =>
  page.locator('[role="menuitem"]').filter({ hasText: label }).click();

const dialog = (page: Page) => page.locator('[role="alertdialog"]');

test(':wa saves the tabs that aren’t showing too, each from its own revision', async ({
  page,
  openFixture,
}) => {
  const { saves } = await openTabs(page, openFixture);

  await edit(page, 'src/crlf.ts', 'x');
  await edit(page, 'src/b.ts', 'y');
  await edit(page, 'src/a.ts', 'z');
  await expect(dots(page)).toHaveCount(3);

  await ex(page, 'wa');
  await expect(dots(page)).toHaveCount(0);

  expect(saves.map(({ path, revision }) => [path, revision]).sort()).toEqual([
    ['src/a.ts', 'r-src/a.ts'],
    ['src/b.ts', 'r-src/b.ts'],
    ['src/crlf.ts', 'r-src/crlf.ts'],
  ]);
  // A kept file keeps the line endings it came with.
  expect(saves.find(({ path }) => path === 'src/crlf.ts')?.text).toBe(
    'x\r\nconst c = 3;\r\nconst d = 4;\r\n',
  );
  await expect(status(page)).toContainText('Saved 3 files');

  // It's saved as far as the kept file knows too, so another edit starts from the new revision.
  await edit(page, 'src/b.ts', 'w');
  await ex(page, 'w');
  await expect.poll(() => saves.length).toBe(4);
  expect(saves[3]?.revision).toMatch(/^saved/);
});

test(':wa never overwrites a kept file that changed on disk, and says which', async ({
  page,
  openFixture,
}) => {
  const { saves, state } = await openTabs(page, openFixture);

  await edit(page, 'src/b.ts', 'y');
  await edit(page, 'src/a.ts', 'z');
  state.conflict.add('src/b.ts');

  await ex(page, 'wa');
  await expect(page.locator('.code-tree-notice')).toContainText(
    'Changed on disk, so not saved: src/b.ts',
  );

  expect(saves.find(({ path }) => path === 'src/b.ts')?.revision).toBe('r-src/b.ts');
  await expect(dots(page)).toHaveCount(1);

  // Going back to it offers the choice at once, rather than waiting on what was cached.
  await showFile(page, 'src/b.ts');
  await expect(page.locator('.file-editor-conflict')).toBeAttached();
});

test(':qa closes what’s saved and asks about the rest, one at a time', async ({
  page,
  openFixture,
}) => {
  await openTabs(page, openFixture);
  await edit(page, 'src/b.ts', 'y');
  await edit(page, 'src/crlf.ts', 'x');
  await showFile(page, 'README.md');
  await showing(page, 'README.md');

  await ex(page, 'qa');
  await expectTabs(page, ['src/b.ts', 'src/crlf.ts']);

  await expect(dialog(page)).toContainText('src/b.ts');
  await dialog(page).getByRole('button').filter({ hasText: 'Discard' }).click();
  await expectTabs(page, ['src/crlf.ts']);

  await expect(dialog(page)).toContainText('src/crlf.ts');
  await dialog(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(await tabNames(page)).toEqual(['src/crlf.ts']);
});

test(':wqa saves everything and closes it, leaving nothing showing', async ({
  page,
  openFixture,
}) => {
  const { saves } = await openTabs(page, openFixture);

  await edit(page, 'src/b.ts', 'y');
  await edit(page, 'src/a.ts', 'z');

  await ex(page, 'wqa');
  await expectTabs(page, []);
  expect(saves.map(({ path }) => path).sort()).toEqual(['src/a.ts', 'src/b.ts']);
  await expect(page.locator('.cm-content')).toHaveCount(0);
});

test(':e opens a project file, with Tab finishing its path', async ({ page, openFixture }) => {
  await openTabs(page, openFixture);
  await page.locator('.cm-content').focus();
  await page.keyboard.type(':e READ');
  await page.keyboard.press('Tab');
  await expect(page.locator('.cm-panels input')).toHaveValue('e README.md');
  await page.keyboard.press('Enter');
  await showing(page, 'README.md');

  await ex(page, 'e nope.ts');
  await expect(status(page)).toContainText("nope.ts isn't a file");
});

test('right-clicking a tab acts on that tab, even if it isn’t showing', async ({
  page,
  openFixture,
}) => {
  await openTabs(page, openFixture);
  await edit(page, 'src/b.ts', '');
  await page.keyboard.press('u');
  await edit(page, 'README.md', '');
  await page.keyboard.press('u');
  await expectTabs(page, ['src/a.ts', 'src/b.ts', 'README.md']);

  await rightClickTab(page, 1);
  await expect(page.locator('[role="menuitem"] [slot="label"]')).toHaveText([
    'Close',
    'Close others',
    'Close to the left',
    'Close to the right',
    'Copy path',
    'Reveal in tree',
  ]);

  await pick(page, 'Reveal in tree');
  await expect.poll(() => page.evaluate('window.revealed')).toBe('src/b.ts');

  await rightClickTab(page, 1);
  await pick(page, 'Close others');
  await expectTabs(page, ['src/b.ts']);
  // What was showing went with them, so the next one takes over without coming back.
  await showing(page, 'src/b.ts');
});

test('dragging a tab onto another moves it there, without opening it', async ({
  page,
  openFixture,
}) => {
  await openTabs(page, openFixture);
  await edit(page, 'src/b.ts', '');
  await page.keyboard.press('u');
  await edit(page, 'src/a.ts', '');
  await page.keyboard.press('u');
  await showFile(page, 'README.md');
  await showing(page, 'README.md');
  await expectTabs(page, ['src/a.ts', 'src/b.ts', 'README.md']);

  const [from, to] = await Promise.all([
    tabs(page).nth(0).boundingBox(),
    tabs(page).nth(2).boundingBox(),
  ]);

  if (!from || !to) throw new Error('The tabs aren’t showing.');

  const y = from.y + from.height / 2;

  await page.mouse.move(from.x + 20, y);
  await page.mouse.down();
  await page.mouse.move(to.x + 20, y, { steps: 4 });
  await page.mouse.up();
  await expectTabs(page, ['src/b.ts', 'README.md', 'src/a.ts']);
  await expect(page.locator('[aria-label="Editing README.md"]')).toBeAttached();
});

test('an image shows as one, and an svg as its picture until asked for its text', async ({
  page,
  openFixture,
}) => {
  await openTabs(page, openFixture);

  const loaded = () =>
    page.evaluate(() => {
      const image = document.querySelector<HTMLImageElement>(
        '.code-image img, .file-editor-preview img',
      );

      return image?.complete && image.naturalWidth > 0 ? (image.getAttribute('src') ?? '') : '';
    });

  await showFile(page, 'logo.png');
  await expect.poll(loaded).toContain('path=logo.png');

  await showFile(page, 'logo.svg');
  await expect.poll(loaded).toContain('path=logo.svg');

  // The Preview toggle; the status line's other toggle is the symbol map's.
  await status(page).getByRole('button', { name: 'Preview', exact: true }).click();
  await expect.poll(loaded).toBe('');
  await showing(page, 'logo.svg');
});

test('autosave saves a file on leaving it, and its kept state agrees', async ({
  page,
  openFixture,
}) => {
  const { saves } = await openTabs(page, openFixture);

  await page.evaluate(`window.setAutosaveMode('leave')`);
  await edit(page, 'src/b.ts', 'y');
  await expect(dots(page)).toHaveCount(1);
  expect(saves).toEqual([]);

  await showFile(page, 'src/a.ts');
  await showing(page, 'src/a.ts');
  await expect.poll(() => saves.length).toBe(1);
  expect(saves[0]).toMatchObject({ path: 'src/b.ts', revision: 'r-src/b.ts' });
  await expect(dots(page)).toHaveCount(0);

  // Coming back, it starts from what that save returned.
  await edit(page, 'src/b.ts', 'w');
  await showFile(page, 'src/a.ts');
  await expect.poll(() => saves.length).toBe(2);
  expect(saves[1]?.revision).toBe('saved1');
});

test('closing a tab and throwing its edits away doesn’t save them', async ({
  page,
  openFixture,
}) => {
  const { saves } = await openTabs(page, openFixture);

  await page.evaluate(`window.setAutosaveMode('leave')`);
  await edit(page, 'src/b.ts', 'y');
  await ex(page, 'q');
  await dialog(page)
    .getByRole('button')
    .filter({ hasText: /discard|don.t save|close/i })
    .click();
  await expectTabs(page, ['src/a.ts']);
  await backendCaughtUp(page);
  expect(saves).toEqual([]);
});

test('Vim tab aliases move through the same files and leave insert mode keys alone', async ({
  page,
  openFixture,
}) => {
  await openTabs(page, openFixture);
  await edit(page, 'src/b.ts', '');
  await edit(page, 'src/a.ts', '');

  for (const [next, previous] of [
    ['gt', 'gT'],
    [']b', '[b'],
    ['L', 'H'],
  ] as const) {
    await (/^\w+$/.test(next) ? typeSequence(page, next) : page.keyboard.type(next));
    await showing(page, 'src/b.ts');
    await (/^\w+$/.test(previous) ? typeSequence(page, previous) : page.keyboard.type(previous));
    await showing(page, 'src/a.ts');
  }

  await page.keyboard.type('igt');
  await page.keyboard.press('Escape');
  await showing(page, 'src/a.ts');
  await expect(page.locator('.cm-line').first()).toHaveText('gt');
});
