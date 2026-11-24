import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

// The Code view's load: the toolbar, the tree and the file hold their places while the folders and
// the folder's files are read.

const FOLDER = '/repo/test-chambers';

const FILES = ['designs/hero.png', 'src/app.ts', 'styles/site.css', 'AGENTS.md', 'README.md'];

// The folders and the tree answer once `held` settles, and the README at once; with `fileHeld`, the
// files wait for it instead.
const codeBackend = (held: Promise<void>, fileHeld?: Promise<void>) => async (request: Request) => {
  const { pathname, searchParams } = new URL(request.url);

  if (pathname === '/api/code/folders') {
    await held;

    return Response.json([
      {
        path: FOLDER,
        name: 'test-chambers',
        detail: 'Project',
        terminal: 'code-0123456789abcdef',
      },
    ]);
  }

  if (pathname === '/api/code/tree') {
    await held;

    return Response.json({ files: FILES.map((path) => ({ path })), truncated: false });
  }

  if (pathname === '/api/code/file') {
    const path = searchParams.get('path') ?? '';

    if (fileHeld) {
      await fileHeld;

      return Response.json({ path, size: CODE.length, text: CODE, revision: 'r1' });
    }

    return Response.json({ path, size: 18, text: '# Test Chambers\n', revision: 'r1' });
  }

  return undefined;
};

// A source file of a few dozen lines, as most are longer than a screen.
const CODE = Array.from({ length: 80 }, (_, line) => `export const value${line} = ${line};\n`).join(
  '',
);

const PARTS = ['.code-toolbar', '.code-folder-select', '.code-tree-pane', '.code-file-pane'];

// Each part's place and size, to the pixel, or null where it isn't shown.
const boxes = (page: Page) =>
  page.evaluate(
    (parts) =>
      parts.map((selector) => {
        const element = document.querySelector(selector);
        const box = element?.getBoundingClientRect();

        return box && box.width > 0
          ? [box.left, box.top, box.width, box.height].map(Math.round)
          : null;
      }),
    PARTS,
  );

const open = async (page: Page, openFixture: (entry: URL) => Promise<void>) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await fakeBackend(page, codeBackend(held));
  await openFixture(new URL('./CodeLoading.fixture.tsx', import.meta.url));
  await expect(page.getByRole('status', { name: 'Finding your folders' })).toBeAttached();

  return release;
};

const loaded = async (page: Page) => {
  await expect(page.locator('[aria-busy]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Folder: test-chambers/ })).toBeVisible();
};

for (const [width, isMobile] of [
  [390, true],
  [1440, false],
] as const)
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile });

    test('the toolbar, tree and file hold their places from loading to loaded', async ({
      page,
      openFixture,
    }) => {
      const release = await open(page, openFixture);

      try {
        const loading = await boxes(page);

        const [pane, lastRow] = await Promise.all([
          page.locator('.code-tree-pane').boundingBox(),
          page.locator('.tree-skeleton-row').last().boundingBox(),
        ]);

        // The tree's rows run the sidebar's whole height, as a project's would.
        expect((lastRow?.y ?? 0) + (lastRow?.height ?? 0)).toBeGreaterThanOrEqual(
          (pane?.y ?? 0) + (pane?.height ?? 0),
        );

        release();
        await loaded(page);

        const after = await boxes(page);

        // A phone opens on the tree, so its file waits behind it.
        expect(after.map((box) => box !== null)).toEqual([true, true, true, !isMobile]);
        expect(after[0]).toEqual(loading[0]);
        expect([after[2], after[3]]).toEqual([loading[2], loading[3]]);
        // The folder's name is as wide as it is on a wide screen; on a phone it takes the line.
        expect(after[1]?.slice(1, isMobile ? 4 : 2)).toEqual(
          loading[1]?.slice(1, isMobile ? 4 : 2),
        );
      } finally {
        release();
      }
    });
  });

test('with the tree hidden, the file takes the whole width while it loads, as it will', async ({
  page,
  openFixture,
}) => {
  const release = await open(page, openFixture);

  try {
    await page.getByRole('button', { name: 'Hide file tree' }).click();
    // The tree slides away first.
    await expect.poll(async () => (await boxes(page))[2]).toBeNull();

    const loading = await boxes(page);

    release();
    await loaded(page);

    const [toolbar, , tree, file] = await boxes(page);

    expect([toolbar, tree, file]).toEqual([loading[0], loading[2], loading[3]]);
  } finally {
    release();
  }
});

// The open file's bars and first line, to the pixel: its tabs, its breadcrumb, its status line.
const EDITOR_PARTS = ['.code-tabs', '.symbol-breadcrumbs', '.code-status'];

const editorBoxes = (page: Page) =>
  page.evaluate((parts) => {
    const box = (element: Element | null) => {
      const rect = element?.getBoundingClientRect();

      return rect ? [rect.left, rect.top, rect.width, rect.height].map(Math.round) : null;
    };

    // The first line's number, in the skeleton or in CodeMirror's gutter.
    const first = document.querySelector(
      '.code-line-skeleton-number, .cm-lineNumbers .cm-gutterElement:not([style*="visibility"])',
    );

    return [...parts.map((selector) => box(document.querySelector(selector))), box(first)?.[1]];
  }, EDITOR_PARTS);

test.describe('at 1440px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('an opening file holds its tab, breadcrumb, first line and status line, and its lines fill the editor', async ({
    page,
    openFixture,
  }) => {
    const { promise: fileHeld, resolve: release } = Promise.withResolvers<void>();

    await fakeBackend(page, codeBackend(Promise.resolve(), fileHeld));
    await openFixture(new URL('./CodeLoading.fixture.tsx', import.meta.url), {
      search: '?file=src/app.ts',
    });

    try {
      const skeleton = page.getByRole('status', { name: 'Opening the file' });

      await expect(skeleton).toBeAttached();

      // Its lines run to the status line, not twenty lines down.
      const [lines, status] = await Promise.all([
        page.locator('.code-lines-skeleton[data-fill]').boundingBox(),
        page.locator('.code-status').boundingBox(),
      ]);

      const lastLine = await page
        .locator('.code-lines-skeleton[data-fill] .code-line-skeleton')
        .last()
        .boundingBox();

      expect((lastLine?.y ?? 0) + (lastLine?.height ?? 0)).toBeGreaterThanOrEqual(status?.y ?? 0);
      expect(lines?.height).toBeGreaterThan(600);

      const loading = await editorBoxes(page);

      release();
      await expect(skeleton).toHaveCount(0);
      await expect(page.locator('.cm-content')).toContainText('export const value0');

      expect(await editorBoxes(page)).toEqual(loading);
    } finally {
      release();
    }
  });
});
