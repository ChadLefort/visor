import type { Page } from '@playwright/test';

import { expect, test } from '~/web/shell/sidebar-routes-page.fixture';

const RAIL = '.sidebar-rail';
const LISTS = '[data-vim-pane="sidebar-lists"]';

const landedIn = async (page: Page, selector: string) => {
  await expect(page.locator(`${selector}:focus-within`).first()).toBeAttached();
  await expect(page.locator('html[data-vim-dimmed]')).toHaveCount(1);

  const parts = page.locator(selector);
  const count = await parts.count();

  await expect(page.locator('[data-vim-landed]')).toHaveCount(count);

  for (let index = 0; index < count; index++) {
    await expect(parts.nth(index)).toHaveAttribute('data-vim-landed');
  }
};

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
  await page.locator('main').evaluate((main) => {
    main.insertAdjacentHTML('beforeend', '<button id="in-page">In the page</button>');
  });

  const inPage = page.locator('#in-page');

  await inPage.focus();
  await page.keyboard.press('Control+h');
  await landedIn(page, LISTS);
  await page.keyboard.press('Control+l');
  await landedIn(page, 'main');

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

  await sidebarToggle(page, 'Collapse sidebar').click();
  await inPage.focus();
  await page.keyboard.press('Control+h');
  await landedIn(page, RAIL);
  await sidebarToggle(page, 'Show sidebar').click();
  await page.keyboard.press('Control+l');
  await landedIn(page, LISTS);
});
