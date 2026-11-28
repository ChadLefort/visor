// In the app's shell: a pane hidden and shown again, like the collapsed sidebar, sits between the
// panes around it again, however focus moved while it was gone.
import type { Page } from '@playwright/test';

import { expect, test } from '~/web/shell/sidebar-routes-page.fixture';

const RAIL = '.sidebar-rail';
const LISTS = '[data-vim-pane="sidebar-lists"]';

// Where a pane key landed: focus is there, it alone is lit, and the page dims around it.
const landedIn = async (page: Page, selector: string) => {
  await expect(page.locator(`${selector}:focus-within`).first()).toBeAttached();
  await expect(page.locator('html[data-vim-dimmed]')).toHaveCount(1);

  const parts = page.locator(selector);
  const count = await parts.count();

  await expect(page.locator('[data-vim-landed]')).toHaveCount(count);

  for (let index = 0; index < count; index++)
    await expect(parts.nth(index)).toHaveAttribute('data-vim-landed');
};

// The sidebar folds and unfolds with a short animation, which the press waits out.
const sidebarToggle = (page: Page, name: string) => ({
  click: async () => {
    await page.locator(RAIL).getByRole('button', { name, exact: true }).click();
    await page.waitForFunction(() =>
      document.getAnimations().every((animation) => animation.playState !== 'running'),
    );
  },
});

test('the sidebar shown again is between the rail and the page', async ({ page, openSidebar }) => {
  await openSidebar('?vim', { width: 1280, height: 900 });
  // The fixture's routes draw nothing, so the page gets something to focus.
  await page.locator('main').evaluate((main) => {
    main.insertAdjacentHTML('beforeend', '<button id="in-page">In the page</button>');
  });

  const inPage = page.locator('#in-page');

  await inPage.focus();
  await page.keyboard.press('Control+h');
  await landedIn(page, LISTS);
  await page.keyboard.press('Control+l');
  await landedIn(page, 'main');

  // Collapsed, nothing is between the page and the rail, and nothing lands in the hidden lists.
  await sidebarToggle(page, 'Collapse sidebar').click();
  await expect(page.locator(LISTS).first()).toBeHidden();
  await inPage.focus();
  await page.keyboard.press('Control+h');
  await landedIn(page, RAIL);
  await page.keyboard.press('Control+l');
  await landedIn(page, 'main');

  await sidebarToggle(page, 'Show sidebar').click();
  await inPage.focus();
  await page.keyboard.press('Control+h');
  await landedIn(page, LISTS);
  await page.keyboard.press('Control+h');
  await landedIn(page, RAIL);
  await page.keyboard.press('Control+l');
  await landedIn(page, LISTS);

  // The other way: from the rail, after the page and the rail were each other's neighbours.
  await sidebarToggle(page, 'Collapse sidebar').click();
  await inPage.focus();
  await page.keyboard.press('Control+h');
  await landedIn(page, RAIL);
  await sidebarToggle(page, 'Show sidebar').click();
  await page.keyboard.press('Control+l');
  await landedIn(page, LISTS);
});
