import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

const WORKTREE = '/worktrees/PROJ-1-nav';
const MAIN = '/repos/bookshop';
const ORPHAN = '/repos/removed-project';

type RouteLocation = {
  search: { folder?: string; file?: string; line?: number };
  historyLength: number;
};

const routeLocation = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { routeLocation: () => RouteLocation }).routeLocation(),
  );

const missingWorktreeBackend = (
  treeRequests: string[],
  mainFiles: string[],
  worktreeGone: () => boolean = () => true,
) => {
  return (request: Request) => {
    const { pathname, searchParams } = new URL(request.url);

    if (pathname === '/api/code/folders') {
      return Response.json([
        {
          path: WORKTREE,
          name: 'PROJ-1-nav',
          detail: 'Worktree for PROJ-1',
          terminal: 'PROJ-1',
          mainCheckout: MAIN,
        },
        {
          path: MAIN,
          name: 'Bookshop',
          detail: 'Project',
          terminal: 'code-0123456789abcdef',
        },
        {
          path: ORPHAN,
          name: 'removed-project',
          detail: 'Project',
          terminal: 'code-fedcba9876543210',
        },
      ]);
    }

    if (pathname === '/api/code/tree') {
      const directory = searchParams.get('folder') ?? '';

      treeRequests.push(directory);

      if (directory === WORKTREE) {
        return worktreeGone()
          ? Response.json(
              { error: `${WORKTREE} no longer exists.`, code: 'not-found' },
              { status: 404 },
            )
          : Response.json({ files: [{ path: 'src/notes.ts' }], truncated: false });
      }

      if (directory === ORPHAN) {
        return Response.json(
          { error: `${ORPHAN} no longer exists.`, code: 'not-found' },
          { status: 404 },
        );
      }

      if (directory === MAIN) {
        return Response.json({ files: mainFiles.map((path) => ({ path })), truncated: false });
      }
    }

    if (pathname === '/api/code/file') {
      const path = searchParams.get('path') ?? '';
      const text = path === 'README.md' ? '# Bookshop\n' : 'export const note = 1;\n';

      return Response.json({ path, size: text.length, text, revision: 'r1' });
    }

    if (pathname === '/api/code/editorconfig') return Response.json({});

    if (pathname === '/api/code/head') return Response.json({ unavailable: 'No history.' });

    return undefined;
  };
};

test('moves from a removed worktree to the main checkout with a toast and replaces history', async ({
  page,
  openFixture,
}) => {
  const treeRequests: string[] = [];

  await fakeBackend(page, missingWorktreeBackend(treeRequests, ['README.md', 'src/index.ts']));
  await openFixture(new URL('./MissingWorktree.fixture.tsx', import.meta.url), {
    search: '?mode=fallback',
  });

  await expect(page.getByRole('button', { name: /^Directory: Bookshop/ })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Worktree removed' })).toContainText(
    'Showing the main checkout of Bookshop instead.',
  );
  await expect(page.getByText(`${WORKTREE} no longer exists.`)).toHaveCount(0);
  expect(await routeLocation(page)).toEqual({ search: { folder: MAIN }, historyLength: 2 });

  await page.evaluate(() => (window as unknown as { goBack: () => void }).goBack());
  await expect(page.getByRole('heading', { name: 'Work' })).toBeVisible();

  const requestsBeforeReopen = treeRequests.filter((directory) => directory === WORKTREE).length;

  await page.getByRole('button', { name: 'Open Code' }).click();
  await expect(page.getByRole('button', { name: /^Directory: Bookshop/ })).toBeVisible();
  expect(treeRequests.filter((directory) => directory === WORKTREE)).toHaveLength(
    requestsBeforeReopen,
  );
});

test('reopening Code stays on the main checkout even when it opens with no file', async ({
  page,
  openFixture,
}) => {
  const treeRequests: string[] = [];

  await fakeBackend(page, missingWorktreeBackend(treeRequests, ['src/index.ts']));
  await openFixture(new URL('./MissingWorktree.fixture.tsx', import.meta.url), {
    search: '?mode=empty-main',
  });

  await expect(page.getByRole('button', { name: /^Directory: Bookshop/ })).toBeVisible();

  await page.evaluate(() => (window as unknown as { openWork: () => Promise<void> }).openWork());
  await expect(page.getByRole('heading', { name: 'Work' })).toBeVisible();

  const deadHits = treeRequests.filter((directory) => directory === WORKTREE).length;

  await page.getByRole('button', { name: 'Open Code' }).click();
  await expect(page.getByRole('button', { name: /^Directory: Bookshop/ })).toBeVisible();
  expect(treeRequests.filter((directory) => directory === WORKTREE)).toHaveLength(deadHits);
});

test('keeps the error banner and editor when a removed worktree has unsaved edits', async ({
  page,
  openFixture,
}) => {
  const treeRequests: string[] = [];
  let gone = false;

  await fakeBackend(
    page,
    missingWorktreeBackend(treeRequests, ['README.md'], () => gone),
  );
  await openFixture(new URL('./MissingWorktree.fixture.tsx', import.meta.url), {
    search: '?mode=dirty',
  });

  const editor = page.locator('.cm-content');

  await expect(page.getByRole('button', { name: /^Directory: PROJ-1-nav/ })).toBeVisible();
  await expect(editor).toContainText('export const note = 1;');
  await editor.click();
  await page.keyboard.type('// keep this draft\n');
  await expect(editor).toContainText('// keep this draft');

  gone = true;
  await page.evaluate(() =>
    (window as unknown as { refetchTrees: () => Promise<void> }).refetchTrees(),
  );

  await expect(page.getByText(`${WORKTREE} no longer exists.`)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Directory: PROJ-1-nav/ })).toBeVisible();
  await expect(editor).toContainText('// keep this draft');
  await expect(page.locator('.toast')).toHaveCount(0);
  expect((await routeLocation(page)).search).toEqual({ folder: WORKTREE, file: 'src/notes.ts' });
});

test('keeps the error notice when a missing directory has no main checkout', async ({
  page,
  openFixture,
}) => {
  const treeRequests: string[] = [];

  await fakeBackend(page, missingWorktreeBackend(treeRequests, ['README.md']));
  await openFixture(new URL('./MissingWorktree.fixture.tsx', import.meta.url), {
    search: '?mode=no-fallback',
  });

  await expect(page.getByText(`${ORPHAN} no longer exists.`)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(page.locator('.toast')).toHaveCount(0);
  expect((await routeLocation(page)).search).toEqual({ folder: ORPHAN, file: 'src/gone.ts' });
});

test('a split pane still offers the other directories when it cannot read its own', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, missingWorktreeBackend([], ['README.md']));
  await openFixture(new URL('./MissingWorktree.fixture.tsx', import.meta.url), {
    search: '?mode=paned',
  });

  await expect(page.getByText(`${ORPHAN} no longer exists.`)).toBeVisible();
  await page.getByRole('button', { name: /^Directory: removed-project/ }).click();
  await page.getByRole('menuitemradio', { name: 'Bookshop' }).click();
  await expect.poll(async () => (await routeLocation(page)).search.folder).toBe(MAIN);
  await expect(page.getByText(`${ORPHAN} no longer exists.`)).toHaveCount(0);
});
