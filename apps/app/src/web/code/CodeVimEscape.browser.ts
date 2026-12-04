import { FILE_TREE_TAG_NAME } from '@pierre/trees';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { gitBackend } from '~/web/git/git-backend.fixture';

const FILES: Record<string, string> = {
  'src/app.ts': 'const line1 = 1;\nconst line2 = 2;\nconst line3 = 3;\n',
  'README.md': '# Hello\n\nSecond line\n',
};

const codeBackend = async (request: Request) => {
  const { pathname, searchParams } = new URL(request.url);

  if (pathname === '/api/code/folders') {
    return Response.json([
      {
        path: '/repo',
        name: 'test-chambers',
        detail: 'Project',
        terminal: 'code-0123456789abcdef',
      },
    ]);
  }

  if (pathname === '/api/code/tree') {
    return Response.json({
      files: [{ path: 'src/app.ts' }, { path: 'README.md' }],
      truncated: false,
    });
  }

  if (pathname === '/api/code/file') {
    const path = searchParams.get('path') ?? '';
    const text = FILES[path] ?? '';

    return Response.json({ path, size: text.length, text, revision: `r-${path}` });
  }

  return undefined;
};

test.use({ viewport: { width: 1440, height: 900 } });

test('Ctrl+O walks code jumps first then returns to the previous route, and Ctrl+I walks back forward', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, codeBackend);
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('./CodeLoading.fixture.tsx', import.meta.url), {
    search: '?vim&shell&file=src/app.ts',
  });

  const editor = page.locator('.file-editor .cm-content');
  const status = page.locator('.code-status');

  await editor.locator('.cm-line').first().click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.file-editor[data-vim="normal"]')).toBeAttached();
  await expect(status).toContainText('Ln 1,');

  await page.keyboard.type('G');
  await expect(status).toContainText('Ln 4,');

  await page.locator(FILE_TREE_TAG_NAME).getByRole('treeitem', { name: 'README.md' }).click();
  await expect(page.locator('[aria-label="Editing README.md"]')).toBeVisible();
  await expect(page.locator('output[data-history-ops]')).toHaveText('replace');

  await editor.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.file-editor[data-vim="normal"]')).toBeAttached();

  await page.keyboard.press('Control+o');
  await expect(page.locator('[aria-label="Editing src/app.ts"]')).toBeVisible();
  await expect(status).toContainText('Ln 4,');

  await page.keyboard.press('Control+o');
  await expect(status).toContainText('Ln 1,');

  await page.keyboard.press('Control+o');
  await expect(page.getByRole('heading', { name: 'Previous chat' })).toBeVisible();

  await page.getByRole('button', { name: 'Reply' }).focus();
  await page.keyboard.press('Control+i');
  await expect(page.locator('[aria-label="Editing src/app.ts"]')).toBeVisible();

  await editor.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+i');
  await expect(status).toContainText('Ln 4,');
  await page.keyboard.press('Control+i');
  await expect(page.locator('[aria-label="Editing README.md"]')).toBeVisible();
  await page.keyboard.press('Control+i');
  await expect(status).toContainText('No later jump');
});

test('Ctrl+H/J/K/L escape Code across the rail, tree, editor, toolbar, and docked terminal', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, codeBackend);
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('./CodeLoading.fixture.tsx', import.meta.url), {
    search: '?vim&shell&file=src/app.ts',
  });

  const editor = page.locator('.file-editor .cm-content');

  await editor.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.file-editor[data-vim="normal"]')).toBeAttached();

  await page.keyboard.press('Control+h');
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.tagName.toLowerCase()))
    .toBe(FILE_TREE_TAG_NAME);
  await expect(page.locator('.code-tree-pane')).toHaveAttribute('data-vim-landed');
  await expect
    .poll(() =>
      page.locator('.code-main').evaluate((element) => Number(getComputedStyle(element).opacity)),
    )
    .toBeLessThan(1);

  await page.keyboard.press('Control+h');
  await expect(page.locator('#rail button')).toBeFocused();
  await expect(page.locator('#rail')).toHaveAttribute('data-vim-landed');

  await page.keyboard.press('Control+l');
  await expect
    .poll(() => page.evaluate(() => document.activeElement?.tagName.toLowerCase()))
    .toBe(FILE_TREE_TAG_NAME);
  await expect(page.locator('.code-tree-pane')).toHaveAttribute('data-vim-landed');

  await page.keyboard.press('Control+l');
  await expect(editor).toBeFocused();
  await expect(page.locator('.code-file-pane')).toHaveAttribute('data-vim-landed');
  await expect
    .poll(() =>
      page
        .locator('.code-tree-pane')
        .evaluate((element) => Number(getComputedStyle(element).opacity)),
    )
    .toBeLessThan(1);

  await page.keyboard.press('Control+k');
  await expect
    .poll(() => page.evaluate(() => Boolean(document.activeElement?.closest('.code-toolbar'))))
    .toBe(true);

  await page.keyboard.press('Control+j');
  await expect(editor).toBeFocused();

  await page.keyboard.press('Control+j');
  await expect(page.locator('#docked-terminal button')).toBeFocused();
});
