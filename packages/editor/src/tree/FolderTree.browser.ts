// In a real browser: happy-dom doesn't retarget events out of the tree's shadow root, so React
// never sees a row's clicks, keys or right-clicks.
import type { Page } from '@playwright/test';
import { backendCaughtUp, expect, fakeBackend, test } from '@visor/testing/browser.fixture';
import * as z from 'zod';

type Change = { path: string; body: Record<string, string> };

const RENAMED_IMPORTS = {
  changes: {
    'file:///repo/imports.ts': [
      {
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 0 } },
        newText: 'updated',
      },
    ],
  },
};

const RpcSchema = z.object({
  id: z.union([z.number(), z.string()]).optional(),
  method: z.string(),
});

// The code API's changes, with a language server for the imports that a rename would update.
const codeBackend = () => {
  const changes: Change[] = [];
  const state = { fail: false, restorable: false, imports: false, servers: [] as string[] };

  let lsp: ReadableStreamDefaultController<Uint8Array> | undefined;

  const emit = (event: string, data: unknown) =>
    lsp?.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));

  const events = (url: URL) => {
    state.servers.push(url.searchParams.get('language') ?? '');

    if (!state.imports)
      return new Response('event: unavailable\ndata: {"reason":"CSS server not installed"}\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      });

    return new Response(
      new ReadableStream({
        start(controller) {
          lsp = controller;
          emit('session', 'imports');
        },
        cancel() {
          lsp = undefined;
        },
      }),
      { headers: { 'Content-Type': 'text/event-stream' } },
    );
  };

  const imports = async (request: Request) => {
    const { message } = (await request.json()) as { message: string };
    const { id, method } = RpcSchema.parse(JSON.parse(message));

    if (id !== undefined)
      emit(
        'message',
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result:
            method === 'initialize'
              ? { capabilities: { workspace: { fileOperations: { willRename: {} } } } }
              : RENAMED_IMPORTS,
        }),
      );

    return Response.json({ ok: true });
  };

  const change = async (request: Request, pathname: string) => {
    const body = (await request.json()) as Record<string, string>;

    changes.push({ path: pathname, body });

    if (state.fail) return Response.json({ error: 'Visor said no' }, { status: 400 });

    if (pathname === '/api/code/new')
      return Response.json({ path: body.path, size: 0, text: '', revision: 'r1' });

    if (pathname === '/api/code/duplicate') return Response.json({ path: 'README copy.md' });

    if (pathname === '/api/code/trash' && state.restorable)
      return Response.json({ ok: true, restore: `kept-${body.path}` });

    return Response.json({ ok: true });
  };

  const handleRequest = (request: Request) => {
    const url = new URL(request.url);

    if (!url.pathname.startsWith('/api/code/')) return undefined;

    if (url.pathname === '/api/code/lsp/events') return events(url);

    if (url.pathname === '/api/code/lsp/imports') return imports(request);

    if (request.method !== 'POST') return Response.json({ files: [], truncated: false });

    return change(request, url.pathname);
  };

  return { changes, state, handleRequest };
};

test.use({ viewport: { width: 1280, height: 800 } });

const TREE = '.code-tree file-tree-container';

const openTree = async (
  page: Page,
  openFixture: (entry: URL, options?: { search?: string }) => Promise<void>,
  search = '',
) => {
  const backend = codeBackend();

  await fakeBackend(page, backend.handleRequest);
  await openFixture(new URL('./FolderTree.fixture.tsx', import.meta.url), { search });
  await expect(row(page, 'README.md')).toBeAttached();

  return backend;
};

const row = (page: Page, path: string) => page.locator(`${TREE} [data-item-path="${path}"]`);

const rows = (page: Page) =>
  page
    .locator(`${TREE} [data-item-path]`)
    .evaluateAll((items) => items.map((item) => (item as HTMLElement).dataset.itemPath));

const selected = (page: Page) => page.locator(`${TREE} [data-item-selected="true"]`);

const opened = (page: Page) => page.evaluate('window.opened');

// A real click just inside a row, where its name is.
const click = async (
  page: Page,
  path: string,
  {
    button = 'left',
    modifiers = [],
  }: { button?: 'left' | 'right'; modifiers?: ('Meta' | 'Shift')[] } = {},
) => {
  const target = row(page, path);
  const box = await target.boundingBox();

  await target.click({ button, modifiers, position: { x: 30, y: (box?.height ?? 0) / 2 } });
};

const drag = async (page: Page, source: string, target: string) => {
  const [from, to] = await Promise.all([
    row(page, source).boundingBox(),
    row(page, target).boundingBox(),
  ]);

  if (!from || !to) throw new Error(`${source} or ${target} isn't showing.`);

  await page.mouse.move(from.x + 30, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 30, to.y + to.height / 2, { steps: 5 });
  await page.mouse.up();
};

const menuItems = (page: Page) => page.locator('[role="menuitem"] [slot="label"]');

const openMenu = async (page: Page, path: string) => {
  await click(page, path, { button: 'right' });
  await expect(menuItems(page).first()).toBeVisible();
};

const pick = (page: Page, label: string) =>
  page
    .locator('[role="menuitem"]')
    .filter({ has: page.locator('[slot="label"]').getByText(label, { exact: true }) })
    .click();

const renameInput = (page: Page) => page.locator(`${TREE} [data-item-rename-input]`);

const finder = (page: Page) => page.locator('.finder-search input');

const notice = (page: Page) => page.locator('.code-tree-notice');

const pressUndo = (page: Page) =>
  notice(page).getByRole('button', { name: 'Undo', exact: true }).click();

const dialog = (page: Page) => page.locator('[role="alertdialog"]');

const confirmTrash = (page: Page) =>
  dialog(page).getByRole('button', { name: 'Move to Trash', exact: true }).click();

// The keys go to a row of the tree, with nothing picked out.
const focusRow = async (page: Page, path: string) => {
  await click(page, 'docs/', { modifiers: ['Meta'] });
  await click(page, 'docs/', { modifiers: ['Meta'] });
  await row(page, path).focus();
};

const filter = (page: Page) => page.locator('.code-tree-filter input');

test('a row offers adding, renaming, moving and the Trash', async ({ page, openFixture }) => {
  await openTree(page, openFixture);
  await openMenu(page, 'README.md');
  await expect(menuItems(page)).toHaveText([
    'New file…',
    'New folder…',
    'Duplicate',
    'Rename',
    'Move…',
    'Copy path',
    'Collapse all',
    'Move to Trash',
  ]);
});

test('Shift+F10 opens the focused row’s menu, from inside the tree’s shadow root', async ({
  page,
  openFixture,
}) => {
  await openTree(page, openFixture);
  await click(page, 'README.md');
  await expect(row(page, 'README.md')).toBeFocused();
  await page.keyboard.press('Shift+F10');
  await expect(menuItems(page).getByText('Duplicate', { exact: true })).toBeVisible();
});

test('Duplicate asks the server for a copy, and opens it', async ({ page, openFixture }) => {
  const { changes } = await openTree(page, openFixture);

  await openMenu(page, 'README.md');
  await pick(page, 'Duplicate');
  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]).toEqual({
    path: '/api/code/duplicate',
    body: { folder: '/repo', path: 'README.md' },
  });
  await expect.poll(() => opened(page)).toContain('README copy.md');
});

test('a folder can’t be duplicated, and Collapse all closes what’s open', async ({
  page,
  openFixture,
}) => {
  await openTree(page, openFixture);
  await click(page, 'src/');
  await expect(row(page, 'src/app.ts')).toBeAttached();

  await openMenu(page, 'src/');
  expect(await menuItems(page).allTextContents()).not.toContain('Duplicate');
  await pick(page, 'Collapse all');
  await expect(row(page, 'src/app.ts')).toHaveCount(0);
});

test('renaming happens in the row, whose typing isn’t taken for the tree’s keys', async ({
  page,
  openFixture,
}) => {
  const { changes } = await openTree(page, openFixture);

  await openMenu(page, 'README.md');
  await pick(page, 'Rename');
  await expect(renameInput(page)).toBeFocused();

  // Selecting the row to rename it doesn't open the file, which would take the focus and commit.
  expect(await opened(page)).toEqual([]);
  await expect(renameInput(page)).toBeFocused();

  await renameInput(page).selectText();
  await page.keyboard.type('jolrad.md');
  await expect(renameInput(page)).toHaveValue('jolrad.md');
  await page.keyboard.press('Enter');

  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]).toEqual({
    path: '/api/code/move',
    body: { folder: '/repo', from: 'README.md', to: 'jolrad.md' },
  });
});

test('a move that fails puts the tree back and says why', async ({ page, openFixture }) => {
  const { changes, state } = await openTree(page, openFixture);

  state.fail = true;
  await openMenu(page, 'README.md');
  await pick(page, 'Rename');
  await expect(renameInput(page)).toBeFocused();
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');

  await expect.poll(() => changes.length).toBe(1);
  await expect(notice(page)).toContainText('Visor said no');
  await expect(row(page, 'README.md')).toBeAttached();
});

test('Esc cancels the path box, and a taken name says so in place', async ({
  page,
  openFixture,
}) => {
  const { state } = await openTree(page, openFixture);

  await openMenu(page, 'README.md');
  await pick(page, 'Move…');
  await expect(finder(page)).toBeAttached();

  state.fail = true;
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
  await expect(page.locator('.finder-error')).toContainText('Visor said no');

  await page.keyboard.press('Escape');
  await expect(finder(page)).toHaveCount(0);
});

test('dragging a row doesn’t open it, and moves it into a folder', async ({
  page,
  openFixture,
}) => {
  const { changes } = await openTree(page, openFixture);

  await drag(page, 'README.md', 'src/');

  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]).toEqual({
    path: '/api/code/move',
    body: { folder: '/repo', from: 'README.md', to: 'src/README.md' },
  });
  expect(await opened(page)).toEqual([]);
});

test('a new file starts in the folder of what was clicked', async ({ page, openFixture }) => {
  const { changes } = await openTree(page, openFixture);

  // Only src's own row is showing until it opens.
  await click(page, 'src/');
  await expect(row(page, 'src/app.ts')).toBeAttached();
  await openMenu(page, 'src/app.ts');
  await pick(page, 'New file…');
  await expect(finder(page)).toBeFocused();
  await expect(finder(page)).toHaveValue('src/');

  await page.keyboard.type('new/thing.ts');
  await page.keyboard.press('Enter');
  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]).toEqual({
    path: '/api/code/new',
    body: { folder: '/repo', path: 'src/new/thing.ts' },
  });
});

test('the Trash asks first, says how much goes, and Cancel keeps it', async ({
  page,
  openFixture,
}) => {
  const { changes } = await openTree(page, openFixture);

  await openMenu(page, 'src/');
  await pick(page, 'Move to Trash');
  await expect(dialog(page)).toContainText('Move src to the Trash?');
  await expect(dialog(page)).toContainText('3 listed files');
  await backendCaughtUp(page);
  expect(changes).toEqual([]);

  await confirmTrash(page);
  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]).toEqual({ path: '/api/code/trash', body: { folder: '/repo', path: 'src' } });
});

test('an empty folder is a row like any other, and takes files', async ({ page, openFixture }) => {
  const { changes } = await openTree(page, openFixture);

  expect(await rows(page)).toContain('docs/');

  await drag(page, 'README.md', 'docs/');
  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]?.body).toEqual({ folder: '/repo', from: 'README.md', to: 'docs/README.md' });
});

test('an empty folder goes to the Trash by its own name', async ({ page, openFixture }) => {
  const { changes } = await openTree(page, openFixture);

  await openMenu(page, 'docs/');
  await pick(page, 'Move to Trash');
  await expect(dialog(page)).toContainText('Move docs to the Trash?');
  await confirmTrash(page);
  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]).toEqual({ path: '/api/code/trash', body: { folder: '/repo', path: 'docs' } });
});

test('New folder takes a path, and Undo takes back one that’s still empty', async ({
  page,
  openFixture,
}) => {
  const { changes } = await openTree(page, openFixture);

  await focusRow(page, 'docs/');
  await page.keyboard.type('A');
  await expect(finder(page)).toBeFocused();
  await expect(finder(page)).toHaveValue('docs/');

  await page.keyboard.type('inner/');
  await page.keyboard.press('Enter');
  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]).toEqual({
    path: '/api/code/new-folder',
    body: { folder: '/repo', path: 'docs/inner' },
  });

  await pressUndo(page);
  await expect.poll(() => changes.length).toBe(2);
  expect(changes[1]).toEqual({
    path: '/api/code/trash-empty',
    body: { folder: '/repo', path: 'docs/inner' },
  });
});

test('a new file offers Undo too', async ({ page, openFixture }) => {
  const { changes } = await openTree(page, openFixture);

  await openMenu(page, 'README.md');
  await pick(page, 'New file…');
  await expect(finder(page)).toBeFocused();
  await page.keyboard.type('made.ts');
  await page.keyboard.press('Enter');
  await pressUndo(page);
  await expect.poll(() => changes.length).toBe(2);
  expect(changes[1]).toEqual({
    path: '/api/code/trash-empty',
    body: { folder: '/repo', path: 'made.ts' },
  });
});

test('⌘-clicking and shift-clicking pick out rows without opening them, and the Trash takes all', async ({
  page,
  openFixture,
}) => {
  const { changes } = await openTree(page, openFixture);

  await click(page, 'README.md', { modifiers: ['Meta'] });
  await click(page, 'docs/', { modifiers: ['Meta'] });
  expect(await opened(page)).toEqual([]);

  await openMenu(page, 'README.md');
  await expect(menuItems(page)).toHaveText(['Copy path', 'Collapse all', 'Move 2 items to Trash']);
  await pick(page, 'Move 2 items to Trash');

  await expect(dialog(page)).toContainText('Move 2 items to the Trash?');
  await backendCaughtUp(page);
  expect(changes).toEqual([]);
  await confirmTrash(page);
  await expect.poll(() => changes.length).toBe(2);
  expect(changes.map(({ body }) => body.path).toSorted()).toEqual(['README.md', 'docs']);
  await expect(notice(page)).toContainText('Get them back from there');
  await expect(notice(page)).not.toContainText('Undo');
  expect(await opened(page)).toEqual([]);
});

test('shift-clicking takes the range, and a plain click goes back to opening one', async ({
  page,
  openFixture,
}) => {
  await openTree(page, openFixture);
  await click(page, 'docs/');
  await click(page, 'README.md', { modifiers: ['Shift'] });
  expect(await opened(page)).toEqual([]);
  await expect(selected(page)).toHaveCount(3);

  await click(page, 'README.md');
  await expect.poll(() => opened(page)).toContain('README.md');
});

test('dragging several moves them as one, and Undo moves them all back', async ({
  page,
  openFixture,
}) => {
  const { changes } = await openTree(page, openFixture);

  // A folder takes what's in it with it, so what's inside isn't moved a second time.
  await click(page, 'src/');
  await expect(row(page, 'src/app.ts')).toBeAttached();
  await click(page, 'README.md', { modifiers: ['Meta'] });
  await click(page, 'src/app.ts', { modifiers: ['Meta'] });

  await drag(page, 'README.md', 'docs/');
  await expect.poll(() => changes.length).toBe(2);
  expect(changes.map(({ body }) => body.to).toSorted()).toEqual(['docs/README.md', 'docs/src']);

  await pressUndo(page);
  await expect.poll(() => changes.length).toBe(4);
  expect(
    changes
      .slice(2)
      .map(({ body }) => body.to)
      .toSorted(),
  ).toEqual(['README.md', 'src']);
});

test('v marks rows, j takes in more, d trashes them, and Esc lets go', async ({
  page,
  openFixture,
}) => {
  const { changes } = await openTree(page, openFixture);

  await focusRow(page, 'docs/');
  await page.keyboard.type('v');
  await page.keyboard.type('j');
  await expect(selected(page)).toHaveCount(2);
  await page.keyboard.type('d');
  await expect(dialog(page)).toContainText('Move 2 items to the Trash?');
  expect(await opened(page)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await backendCaughtUp(page);
  expect(changes).toEqual([]);

  await focusRow(page, 'docs/');
  await page.keyboard.type('v');
  await page.keyboard.press('Escape');
  await page.keyboard.type('d');
  await expect(dialog(page)).toContainText('Move docs to the Trash?');
});

const moveReadmeToX = async (page: Page) => {
  await openMenu(page, 'README.md');
  await pick(page, 'Move…');
  await expect(finder(page)).toBeAttached();
  await page.keyboard.type('x');
  await page.keyboard.press('Enter');
};

test('a rename can be undone, through the same move as any other', async ({
  page,
  openFixture,
}) => {
  const { changes } = await openTree(page, openFixture);

  await moveReadmeToX(page);
  await pressUndo(page);
  await expect.poll(() => changes.length).toBe(2);
  expect(changes[1]).toEqual({
    path: '/api/code/move',
    body: { folder: '/repo', from: 'README.mdx', to: 'README.md' },
  });
  await expect(notice(page)).toContainText('Moved back');
  await expect(notice(page)).not.toContainText('Undo');
});

test('an undo the server refuses says why, and stays', async ({ page, openFixture }) => {
  const { changes, state } = await openTree(page, openFixture);

  await moveReadmeToX(page);
  await expect(notice(page)).toContainText('Undo');
  state.fail = true;
  await pressUndo(page);
  await expect.poll(() => changes.length).toBe(2);
  await expect(notice(page)).toContainText('Visor said no');
});

test('where the Trash has a way back, Undo restores what went', async ({ page, openFixture }) => {
  const { changes, state } = await openTree(page, openFixture);

  state.restorable = true;
  await openMenu(page, 'README.md');
  await pick(page, 'Move to Trash');
  await expect(dialog(page)).toBeAttached();
  await confirmTrash(page);
  await pressUndo(page);
  await expect.poll(() => changes.length).toBe(2);
  expect(changes[1]).toEqual({
    path: '/api/code/restore',
    body: { folder: '/repo', path: 'README.md', restore: 'kept-README.md' },
  });
});

test('/ filters the tree, Esc clears it and gives the keys back', async ({ page, openFixture }) => {
  await openTree(page, openFixture);
  await focusRow(page, 'README.md');
  await page.keyboard.type('/');
  await expect(filter(page)).toBeFocused();
  await page.keyboard.type('util');
  await expect(row(page, 'src/lib/util.ts')).toBeAttached();
  await expect(row(page, 'README.md')).toHaveCount(0);
  await expect(filter(page)).toHaveValue('util');

  await page.keyboard.press('Escape');
  await expect(filter(page)).toHaveCount(0);
  expect(await rows(page)).toContain('README.md');
  await expect
    .poll(() =>
      page.evaluate((selector) => {
        const host = document.querySelector(selector);

        return document.activeElement === host && host?.shadowRoot?.activeElement !== null;
      }, TREE),
    )
    .toBe(true);
});

test('a folder’s name matches too, and Enter opens the file a filter leaves', async ({
  page,
  openFixture,
}) => {
  await openTree(page, openFixture);
  await focusRow(page, 'README.md');
  await page.keyboard.type('/');
  await expect(filter(page)).toBeFocused();
  await page.keyboard.type('docs');
  await expect(row(page, 'docs/')).toBeAttached();
  await expect(row(page, 'README.md')).toHaveCount(0);

  await filter(page).selectText();
  await page.keyboard.type('more.ts');
  await expect(row(page, 'src/lib/more.ts')).toBeAttached();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect.poll(() => opened(page)).toContain('src/lib/more.ts');
  await expect(filter(page)).toHaveCount(0);
});

test('a changed list doesn’t take the filter away from whoever’s typing', async ({
  page,
  openFixture,
}) => {
  await openTree(page, openFixture);
  await focusRow(page, 'README.md');
  await page.keyboard.type('/');
  await expect(filter(page)).toBeFocused();
  await page.keyboard.type('util');
  await expect(row(page, 'src/lib/util.ts')).toBeAttached();
  // The tree redraws its rows once the new list has landed.
  await page.evaluate((selector) => {
    const root = document.querySelector(selector)?.shadowRoot;

    Object.assign(globalThis, { treeRedrawn: false });

    if (root)
      new MutationObserver(() => Object.assign(globalThis, { treeRedrawn: true })).observe(root, {
        childList: true,
        subtree: true,
        attributes: true,
      });
  }, TREE);
  await page.evaluate(`setPaths(['README.md', 'added.ts', 'src/app.ts', 'src/lib/util.ts'])`);
  await expect.poll(() => page.evaluate('globalThis.treeRedrawn')).toBe(true);
  await expect(filter(page)).toHaveValue('util');
  expect(await rows(page)).not.toContain('added.ts');
});

test('a changed list keeps folders open, and a new file can be chosen', async ({
  page,
  openFixture,
}) => {
  await openTree(page, openFixture);
  await click(page, 'src/');
  await expect(row(page, 'src/app.ts')).toBeAttached();

  await page.evaluate(`setPaths(['README.md', 'added.ts', 'src/app.ts', 'src/lib/util.ts'])`);
  await expect(row(page, 'added.ts')).toBeAttached();
  expect(await rows(page)).toContain('src/app.ts');

  await click(page, 'added.ts');
  await expect.poll(() => opened(page)).toContain('added.ts');
});

test('can’t change anything without the in-app editor', async ({ page, openFixture }) => {
  const { changes } = await openTree(page, openFixture, '?readonly');

  await click(page, 'README.md', { button: 'right' });
  await expect(menuItems(page)).toHaveText(['Copy path', 'Collapse all']);
  await page.keyboard.press('Escape');
  await focusRow(page, 'README.md');
  await page.keyboard.type('A');
  await backendCaughtUp(page);
  expect(changes).toEqual([]);
  await expect(finder(page)).toHaveCount(0);
});

const renameTo = async (page: Page, from: string, to: string) => {
  await expect(row(page, from)).toBeAttached();
  await openMenu(page, from);
  await pick(page, 'Rename');
  await expect(renameInput(page)).toBeFocused();
  await page.keyboard.type(to);
  await page.keyboard.press('Enter');
};

test('moving CSS asks no language server and just moves the file', async ({
  page,
  openFixture,
}) => {
  const { changes, state } = await openTree(page, openFixture);

  await page.evaluate('window.setPaths(["style.css"])');
  await renameTo(page, 'style.css', 'theme.css');
  await expect.poll(() => changes.some(({ path }) => path === '/api/code/move')).toBe(true);
  expect(changes.find(({ path }) => path === '/api/code/move')?.body).toEqual({
    folder: '/repo',
    from: 'style.css',
    to: 'theme.css',
  });
  await expect(notice(page)).toHaveText(/^Moved/);
  await expect(notice(page)).not.toContainText('Moved, but');
  expect(state.servers).toEqual([]);
});

test('an unsaved importer keeps its contents while the move completes', async ({
  page,
  openFixture,
}) => {
  const { changes, state } = await openTree(page, openFixture);

  state.imports = true;
  await page.evaluate('window.setPaths(["util.ts", "imports.ts"]); window.dirty("imports.ts")');
  await renameTo(page, 'util.ts', 'helpers.ts');
  await expect.poll(() => changes.some(({ path }) => path === '/api/code/move')).toBe(true);
  expect(changes.map(({ path }) => path)).toEqual(['/api/code/move']);
  await expect(page.locator('body')).toContainText('couldn’t update imports.ts');
});

const folderIcon = (page: Page, path: string) =>
  row(page, path)
    .locator('[data-item-section="icon"]')
    .evaluate((icon) => {
      const after = getComputedStyle(icon, '::after');

      return {
        width: after.width,
        mask: after.maskImage.includes('svg') ? after.maskImage : 'none',
      };
    });

test('folders show a folder icon, open while they are', async ({ page, openFixture }) => {
  await openTree(page, openFixture);

  const closed = await folderIcon(page, 'src/');

  expect(closed.width).toBe('16px');
  expect(closed.mask).not.toBe('none');

  await click(page, 'src/');
  await expect(row(page, 'src/app.ts')).toBeAttached();

  const open = await folderIcon(page, 'src/');

  expect(open.mask).not.toBe('none');
  expect(open.mask).not.toBe(closed.mask);
});

// What a row's name shows: its parts' visible text, and whether any two parts' boxes overlap.
const shownName = (page: Page, path: string) =>
  row(page, path).evaluate((item) => {
    const parts = [...item.querySelectorAll('[data-truncate-content="visible"]')];

    const boxes = parts.map((part) =>
      (part.closest('[data-truncate-container]') ?? part).getBoundingClientRect(),
    );

    const markers = [...item.querySelectorAll('[data-truncate-marker]')].filter(
      (marker) =>
        getComputedStyle(marker).display !== 'none' && getComputedStyle(marker).opacity !== '0',
    );

    return {
      text: parts.map((part) => part.textContent).join(''),
      markers: markers.length,
      overlap: boxes.some(
        (box, index) => index > 0 && box.left < (boxes[index - 1]?.right ?? 0) - 0.5,
      ),
    };
  });

test('a long name in a narrow tree cuts cleanly at every width', async ({ page, openFixture }) => {
  await openTree(page, openFixture);

  const names = [
    'useCommonFilters.spec.ts',
    'useAuthInitialization.spec.tsx',
    'useContactRatingAvailable.ts',
  ];

  await page.evaluate(`window.setPaths(${JSON.stringify(names)})`);
  await expect(row(page, names[0] ?? '')).toBeAttached();

  for (const width of [120, 150, 180, 210]) {
    await page.locator('main').evaluate((main, wide) => {
      main.style.width = `${wide}px`;
    }, width);

    // Once the names have been laid out again at this width.
    for (const name of names)
      await expect
        .poll(() => shownName(page, name))
        .toEqual({ text: name, markers: 0, overlap: false });
  }
});
