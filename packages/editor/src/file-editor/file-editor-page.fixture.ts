import type { Page } from '@playwright/test';
import { expect, fakeBackend, test as base } from '@visor/testing/browser.fixture';

type SaveBody = { text: string; revision?: string; format?: boolean };

// What's on disk when a conflict is reloaded, unlike the file the page opened with.
const LATEST = { path: 'src/app.ts', size: 16, text: 'from the disk;\n', revision: 'r9' };

// The file `FileEditor.fixture.tsx` opens with, which is on disk until a save or a conflict.
const openedFile = (search: string) => {
  const asked = new URLSearchParams(search);
  const text = asked.get('text') ?? 'const first = 1;\nconst second = 2;\nconst third = 3;\n';

  return {
    path: asked.get('path') ?? 'src/app.ts',
    size: text.length,
    text,
    revision: 'r1',
    ...(asked.get('encoding') ? { encoding: asked.get('encoding') ?? '' } : {}),
    ...(asked.get('refused') ? { refused: asked.get('refused') ?? '' } : {}),
    ...(asked.has('large') ? { large: true as const } : {}),
  };
};

// A commit's subject is anyone's writing, so it's written to break out if it's ever read as markup.
const BLAME = {
  commit: 'abcdef0123456789abcdef0123456789abcdef01',
  author: 'Ada <i>Lovelace</i>',
  date: '2026-01-02T03:04:05.000Z',
  subject: '<img src=x onerror="globalThis.injected = true"> Fix the thing',
};

type EditorOptions = {
  /** The page's search, which picks the file and how it opens, like `?read-only`. */
  search?: string;
  /** The file as Git's HEAD has it, or nothing for a file that isn't in HEAD. */
  head?: string;
  /** What `.editorconfig` says, answered only once the test calls `releaseEditorConfig`. */
  editorConfig?: object;
  /** Another fixture page that shows the editor. */
  entry?: URL;
};

// The code API's disk, with what the page asked of it.
const codeBackend = ({ search = '', head, editorConfig }: EditorOptions) => {
  const heads: string[] = [];
  const blames: string[] = [];
  const saves: (SaveBody & { path?: string })[] = [];
  const made: string[] = [];
  const state = { conflict: false };
  const config = Promise.withResolvers<void>();
  // What a read finds, like a disk: a reread the editor makes on its own then changes nothing.
  let disk: ReturnType<typeof openedFile> = openedFile(search);

  const handleSave = async (request: Request) => {
    const body = (await request.json()) as SaveBody & { path: string };

    saves.push(body);

    if (state.conflict && body.revision)
      return Response.json({ error: 'This file changed on disk.' }, { status: 409 });

    disk = {
      path: body.path,
      size: body.text.length,
      text: body.text,
      revision: `r${saves.length + 1}`,
    };

    return Response.json(disk);
  };

  const handleNew = async (request: Request) => {
    const { path } = (await request.json()) as { path: string };

    made.push(path);

    if (path === 'taken.ts')
      return Response.json(
        { error: 'Something with that name is already there.' },
        { status: 400 },
      );

    return Response.json({ path, size: 0, text: '', revision: 'empty' });
  };

  const handleRequest = async (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/new') return handleNew(request);

    if (pathname === '/api/code/blame') {
      blames.push(searchParams.get('line') ?? '');

      return Response.json(BLAME);
    }

    if (pathname === '/api/code/head') {
      heads.push(searchParams.get('path') ?? '');

      return Response.json(head === undefined ? { unavailable: 'Not in HEAD' } : { text: head });
    }

    // Held until the test says, as a slow disk might, so it lands after the file shows.
    if (pathname === '/api/code/editorconfig' && editorConfig) {
      await config.promise;

      return Response.json(editorConfig);
    }

    if (pathname === '/api/code/tree')
      return Response.json({
        files: [disk.path, ...made].map((path) => ({ path })),
        truncated: false,
      });

    if (pathname !== '/api/code/file') return undefined;

    if (request.method === 'POST') return handleSave(request);

    // Someone else wrote it, which is what a conflict found.
    return Response.json(state.conflict ? LATEST : disk);
  };

  return {
    handleRequest,
    saves,
    made,
    heads,
    blames,
    conflictNext: () => {
      state.conflict = true;
    },
    releaseEditorConfig: () => config.resolve(),
  };
};

/**
 * The browser test for the file editor. `openEditor` fakes the code API, opens `FileEditor.fixture`
 * (or `entry`) at 1280 × 900 and focuses the editor once its commands are registered, ready to type.
 * It returns what the page saved, made and asked for, and the status line. Register any other fake
 * with `fakeBackend` before it; the editor's own answers come first.
 */
export const test = base.extend<{
  openEditor: (options?: EditorOptions) => Promise<ReturnType<typeof codeBackend>>;
}>({
  openEditor: async ({ page, openFixture }, use) => {
    await use(async (options = {}) => {
      const backend = codeBackend(options);

      await fakeBackend(page, backend.handleRequest);
      await openFixture(options.entry ?? new URL('./FileEditor.fixture.tsx', import.meta.url), {
        search: options.search,
      });
      await expect(page.locator('[data-commands-ready]')).toBeAttached();
      await page.locator('.cm-content').focus();
      await expect(page.locator('.cm-content')).toBeFocused();

      return backend;
    });
  },
});

export { expect };

/** The status line under the editor. */
export const status = (page: Page) => page.locator('.code-status');

/** The editor's lines as they show, counting from zero. */
export const line = (page: Page, index: number) => page.locator('.cm-line').nth(index);

/** Types an ex command, or any text, and presses Enter. */
export const command = async (page: Page, typed: string) => {
  await page.keyboard.type(typed);
  await page.keyboard.press('Enter');
};

/** The keys which-key offers to finish what's half typed. */
export const whichKey = (page: Page) => page.locator('.which-key kbd');

/** The context menu's labels, in order. */
export const menuItems = (page: Page) => page.locator('[role="menuitem"] [slot="label"]');

/** A real right click, just inside the start of a line counting from zero, or of what's named. */
export const rightClick = async (page: Page, index: number, selector = '.cm-line') => {
  const target = page.locator(selector).nth(index);
  const box = await target.boundingBox();

  await target.click({ button: 'right', position: { x: 12, y: (box?.height ?? 0) / 2 } });
};

/** Right-clicks a line, or what's named, and waits for the context menu. */
export const openMenu = async (page: Page, index: number, selector?: string) => {
  await rightClick(page, index, selector);
  await expect(menuItems(page).first()).toBeVisible();
};

/** Clicks a context menu item once the menu has finished opening, and waits for it to close. */
export const pickFromMenu = async (page: Page, label: string) => {
  await expect(page.locator('.context-menu[data-placement]:not([data-entering])')).toBeVisible();
  await page
    .locator('[role="menuitem"]')
    .filter({ has: page.locator('[slot="label"]').getByText(label, { exact: true }) })
    .click();
  await expect(menuItems(page)).toHaveCount(0);
};
