import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

// The Code view's load: the toolbar, the tree and the file hold their places while the folders and
// the folder's files are read.

const FOLDER = '/repo/test-chambers';

const FILES = ['designs/hero.png', 'src/app.ts', 'styles/site.css', 'AGENTS.md', 'README.md'];

// The folders and the tree answer once `held` settles; the README answers at once.
const codeBackend = (held: Promise<void>) => async (request: Request) => {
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

    return Response.json({ path, size: 18, text: '# Test Chambers\n', revision: 'r1' });
  }

  return undefined;
};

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
    await page.waitForFunction(() =>
      document.getAnimations().every((animation) => animation.playState !== 'running'),
    );

    const loading = await boxes(page);

    expect(loading[2]).toBeNull();
    release();
    await loaded(page);

    const [toolbar, , tree, file] = await boxes(page);

    expect([toolbar, tree, file]).toEqual([loading[0], loading[2], loading[3]]);
  } finally {
    release();
  }
});
