// In a real browser, since the tree draws its rows in a shadow root happy-dom doesn't retarget from.
import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

const rows = (page: Page) => page.locator('.code-tree [data-item-path]');

const row = (page: Page, path: string) => page.locator(`.code-tree [data-item-path="${path}"]`);

const filter = (page: Page) => page.getByRole('searchbox', { name: 'Filter files' });

test.beforeEach(async ({ page, openFixture }) => {
  await fakeBackend(page, (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/code/lsp/events')
      return new Response('event: unavailable\ndata: {"reason":"not installed"}\n\n', {
        headers: { 'Content-Type': 'text/event-stream' },
      });

    return Response.json({ files: [], truncated: false });
  });
  await openFixture(new URL('./FolderTree.fixture.tsx', import.meta.url));
  await expect(row(page, 'README.md')).toBeVisible();

  await row(page, 'README.md').click();
  await page.keyboard.press('/');
  await expect(filter(page)).toBeFocused();
  await page.keyboard.type('util');
  await expect(row(page, 'README.md')).toHaveCount(0);
});

test('a changed list is filtered again, and the filter stays', async ({ page }) => {
  await page.evaluate(`setPaths(['README.md', 'src/app.ts', 'src/lib/util.ts', 'utils.ts'])`);

  await expect(row(page, 'utils.ts')).toBeVisible();
  await expect(row(page, 'src/lib/util.ts')).toBeVisible();
  await expect(row(page, 'README.md')).toHaveCount(0);
  await expect(filter(page)).toHaveValue('util');
  await expect(filter(page)).toBeFocused();
});

test('a match that leaves the list goes from the filter', async ({ page }) => {
  await page.evaluate(`setPaths(['README.md', 'src/app.ts', 'src/lib/tools.ts', 'util-two.ts'])`);

  await expect(row(page, 'util-two.ts')).toBeVisible();
  await expect(row(page, 'src/lib/util.ts')).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  await expect(filter(page)).toHaveValue('util');
});

test('closing the filter after a new list brings back the folders as they were', async ({
  page,
}) => {
  await page.evaluate(`setPaths(['README.md', 'src/app.ts', 'src/lib/util.ts', 'utils.ts'])`);
  await expect(row(page, 'utils.ts')).toBeVisible();

  await page.keyboard.press('Escape');
  await expect(filter(page)).toHaveCount(0);
  await expect(row(page, 'README.md')).toBeVisible();
  await expect(row(page, 'src/app.ts')).toHaveCount(0);
});

test('a changed list keeps the match the owner arrowed to, which Enter opens', async ({ page }) => {
  await page.evaluate(`setPaths(['README.md', 'a-util.ts', 'b-util.ts', 'c-util.ts'])`);
  await expect(row(page, 'c-util.ts')).toBeVisible();

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');

  // A file that sorts first arrives, which would take the focus as the first match.
  await page.evaluate(
    `setPaths(['README.md', '0-util.ts', 'a-util.ts', 'b-util.ts', 'c-util.ts'])`,
  );
  await expect(row(page, '0-util.ts')).toBeVisible();
  await expect(filter(page)).toBeFocused();

  await page.keyboard.press('Enter');
  await expect.poll(() => page.evaluate('window.opened')).toContain('c-util.ts');
  expect(await page.evaluate('window.opened')).not.toContain('0-util.ts');
});
