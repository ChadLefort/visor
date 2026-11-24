import type { Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { gitBackend } from './git-backend.fixture';

// Git's panes and keys in every place it shows, by keyboard alone: Ctrl+H/J/K/L into, around and out
// of it with the rest dimmed, and Space g g, g l and w g.

const landed = (page: Page) => page.locator('[data-vim-landed]');

// Dimmed, as everything around the pane a pane key landed in is.
const dims = (page: Page, selector: string) =>
  expect
    .poll(() =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => Number(getComputedStyle(element).opacity)),
    )
    .toBeLessThan(1);

const openChat = async (page: Page, openFixture: OpenFixture) => {
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('../conversation/ConversationLoad.fixture.tsx', import.meta.url), {
    search: '?vim&keys&worktree',
  });
  await page.evaluate('window.release()');
  await expect(page.locator('.composer .cm-content')).toBeVisible();
};

// Leader and pane keys come from the conversation, away from the message box.
const leave = async (page: Page) => {
  await page.locator('.timeline').click({ position: { x: 20, y: 20 } });
  await page.keyboard.press('Escape');
};

const panel = (page: Page) => page.locator('.run-panel');
const tab = (page: Page, name: string) => panel(page).getByRole('tab', { name, exact: true });

test.use({ viewport: { width: 1600, height: 900 } });

test('Ctrl+L from a chat lands in its Git, dimming the conversation, and Ctrl+J/K and H/L walk Git', async ({
  page,
  openFixture,
}) => {
  await openChat(page, openFixture);
  await leave(page);
  await page.keyboard.type(' gg');
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');
  await expect(panel(page).locator('.git-panel-head')).toBeVisible();

  await leave(page);
  await page.keyboard.press('Control+l');
  await expect(landed(page)).toHaveCount(1);
  await expect(panel(page).locator('[data-vim-landed]')).toHaveCount(1);
  await dims(page, '.conversation-panel');

  // Up through how the changes show and the branch to the tabs, which H and L switch.
  await page.keyboard.press('Control+k');
  await expect(panel(page).locator('.git-changes-bar')).toHaveAttribute('data-vim-landed');
  await page.keyboard.press('Control+k');
  await expect(panel(page).locator('.git-panel-head')).toHaveAttribute('data-vim-landed');
  await page.keyboard.press('Control+k');
  await expect(panel(page).locator('.panel-tabs')).toHaveAttribute('data-vim-landed');
  await page.keyboard.press('L');
  await expect(tab(page, 'History')).toHaveAttribute('aria-selected', 'true');

  // Down to the branch and the commits, which j steps through.
  await page.keyboard.press('Control+j');
  await expect(panel(page).locator('.git-panel-head')).toHaveAttribute('data-vim-landed');
  await page.keyboard.press('Control+j');
  await expect(panel(page).locator('.git-graph')).toHaveAttribute('data-vim-landed');

  const rows = panel(page).locator('.git-graph-row');

  await expect(rows.first()).toBeFocused();
  await page.keyboard.press('j');
  await expect(rows.nth(1)).toBeFocused();

  // And back out to the conversation, the panel dimmed behind it.
  await page.keyboard.press('Control+h');
  await expect(page.locator('.timeline-region')).toHaveAttribute('data-vim-landed');
  await dims(page, '.desktop-run-details');
});

test("Space g g toggles a chat's Git, Space w g shows it and lands on it, and Space g l on its history", async ({
  page,
  openFixture,
}) => {
  await openChat(page, openFixture);
  await leave(page);
  await page.keyboard.type(' gg');
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.type(' gg');
  await expect(panel(page)).toHaveCount(0);

  await page.keyboard.type(' wg');
  await expect(tab(page, 'Changes')).toHaveAttribute('aria-selected', 'true');
  await expect(panel(page).locator('.git-branch-row')).toBeFocused();
  await dims(page, '.conversation-panel');

  // Which-key names Git's keys under g.
  await leave(page);
  await page.keyboard.type(' g');
  await expect(page.locator('.which-key')).toContainText('Git history');
  await page.keyboard.press('l');
  await expect(tab(page, 'History')).toHaveAttribute('aria-selected', 'true');
  await expect(panel(page).locator('.git-graph')).toHaveAttribute('data-vim-landed');
});

test('Space w g lands on Git the first time, before its status has loaded', async ({
  page,
  openFixture,
}) => {
  await openChat(page, openFixture);
  await leave(page);
  await page.keyboard.type(' wg');
  await expect(panel(page).locator('.git-branch-row')).toBeFocused();
});

test('in the Git window, Ctrl+H/L walk the files, the diff and Git beside them, Space e hides Files, and Space g g, w g and g l go to Git', async ({
  page,
  openFixture,
}) => {
  await openChat(page, openFixture);
  await leave(page);
  await page.keyboard.type(' gl');
  await panel(page).locator('.git-graph-row').first().click();

  const git = page.getByRole('dialog');
  const files = git.locator('.diff-file-tree-pane');
  const diff = git.locator('.diff-review-preview');
  const side = git.locator('.git-side');

  await expect(files).toBeVisible();
  await diff.focus();

  await page.keyboard.press('Control+h');
  await expect(files).toHaveAttribute('data-vim-landed');
  await dims(page, '.diff-review-preview');

  await page.keyboard.press('Control+l');
  await expect(diff).toHaveAttribute('data-vim-landed');
  await dims(page, '.diff-file-tree-pane');

  await page.keyboard.press('Control+l');
  await expect(side.locator('[data-vim-landed]')).toHaveCount(1);
  await dims(page, '.git-window-center');

  // Back on the diff, Space e hides Files and shows them again, and Space brings which-key.
  await page.keyboard.press('Control+h');
  await expect(diff).toHaveAttribute('data-vim-landed');
  await page.keyboard.type(' e');
  await expect(files).toHaveCount(0);
  await page.keyboard.type(' e');
  await expect(files).toBeVisible();
  await page.keyboard.type(' ');
  await expect(page.locator('.which-key')).toBeVisible();
  await page.keyboard.press('Escape');

  // Space g g hides Git beside the diff and shows it, Space g l shows it first when it's hidden, and
  // Space w g goes to its branch.
  await page.keyboard.type(' gg');
  await expect(side).toHaveCount(0);
  await page.keyboard.type(' gl');
  await expect(side.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  await expect(side.locator('.git-graph')).toHaveAttribute('data-vim-landed');
  await page.keyboard.type(' gg');
  await expect(side).toHaveCount(0);
  await page.keyboard.type(' wg');
  await expect(side.locator('.git-panel-head')).toHaveAttribute('data-vim-landed');

  // Left of Git, by layout rather than back where Ctrl+L came from, is the diff.
  await page.keyboard.press('Control+h');
  await expect(diff).toHaveAttribute('data-vim-landed');
});

const codeBackend = async (request: Request) => {
  const { pathname, searchParams } = new URL(request.url);

  if (pathname === '/api/code/folders')
    return Response.json([
      {
        path: '/repo',
        name: 'test-chambers',
        detail: 'Project',
        terminal: 'code-0123456789abcdef',
      },
    ]);

  if (pathname === '/api/code/tree')
    return Response.json({
      files: [{ path: 'src/app.ts' }, { path: 'README.md' }],
      truncated: false,
    });

  if (pathname === '/api/code/file') {
    const path = searchParams.get('path') ?? '';

    return Response.json({ path, size: 26, text: 'export const app = true;\n', revision: 'r1' });
  }

  return undefined;
};

test("from Code's editor in normal mode, Space g g toggles Git, Ctrl+L lands there dimming the code, and Space g l opens History", async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, codeBackend);
  await fakeBackend(page, gitBackend().handle);
  await openFixture(new URL('../code/CodeLoading.fixture.tsx', import.meta.url), {
    search: '?vim&file=src/app.ts',
  });

  const editor = page.locator('.file-editor .cm-content');
  const git = page.locator('aside.git-panel');

  await editor.click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.file-editor[data-vim="normal"]')).toBeAttached();
  await page.keyboard.type(' gg');
  await expect(git).toBeVisible();

  await editor.click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+l');
  await expect(git.locator('[data-vim-landed]')).toHaveCount(1);
  await dims(page, '.code-file-pane');

  await page.keyboard.press('Control+h');
  await expect(editor).toBeFocused();
  await page.keyboard.press('Escape');
  await page.keyboard.type(' gg');
  await expect(git).toHaveCount(0);

  await page.keyboard.type(' gl');
  await expect(git.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  await expect(git.locator('.git-graph')).toHaveAttribute('data-vim-landed');
});
