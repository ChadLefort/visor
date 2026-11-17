// In a real browser: compact rows show a ticket's whole key, however long its project key is, and
// the rail's To-dos count sits in its button's corner, on a desktop and in a phone's sheet.
import type { Page } from '@playwright/test';

import { capture, expect, openNavigation, sidebarRoot, test } from './sidebar-routes-page.fixture';

const SIDEBAR = new URL('./Sidebar.fixture.tsx', import.meta.url);

test.use({ viewport: { width: 1280, height: 900 } });

test('a narrow compact sidebar shows the whole of a key longer than two letters', async ({
  page,
  openFixture,
}) => {
  await openFixture(SIDEBAR, { search: '?density=compact' });
  await expect(page.locator('.sidebar[data-cards=compact]')).toBeAttached();
  await page.locator('.sidebar').evaluate((sidebar: HTMLElement) => {
    sidebar.style.width = '260px';
  });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const row = page.locator('.ticket-item').filter({ hasText: 'Long key fixture' });
  const key = row.locator('.ticket-item-top > .mono');

  await expect(key).toHaveText('TEST-412');
  // An ellipsis leaves the text wider than the box that shows it.
  expect(await key.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await expect(row.locator('.ticket-summary')).toBeVisible();
});

// The To-dos button's count: what it says, and whether its badge sits inside the button.
const dueBadge = (page: Page) =>
  sidebarRoot(page)
    .getByRole('button', { name: 'To-dos, 1 due today' })
    .evaluate((button) => {
      const badge = getComputedStyle(button, '::after');
      const box = button.getBoundingClientRect();
      const top = Number.parseFloat(badge.top);
      const right = Number.parseFloat(badge.right);

      return {
        text: badge.content,
        inside:
          top >= 0 &&
          right >= 0 &&
          top + Number.parseFloat(badge.height) <= box.height &&
          right + Number.parseFloat(badge.width) <= box.width,
      };
    });

for (const width of [1280, 390])
  test(`the rail counts the to-dos due today on To-dos, and has no Board, at ${width}px`, async ({
    page,
    openSidebar,
  }) => {
    await openSidebar('?calendar', { width, height: 900 });
    await openNavigation(page);

    const rail = sidebarRoot(page).getByRole('navigation', { name: 'Workspace views' });

    await expect(rail.getByRole('button', { name: 'To-dos, 1 due today' })).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Development' })).toBeVisible();
    await expect(rail.getByRole('button', { name: /^Board/ })).toHaveCount(0);
    expect(await dueBadge(page)).toEqual({ text: '"1"', inside: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await capture(page, `todos-rail-count-${width}`);
  });

test('with Vim, j steps from Development to To-dos, which says its count and opens', async ({
  page,
  openSidebar,
}) => {
  await openSidebar('?calendar&vim', { width: 1280, height: 900 });

  const rail = sidebarRoot(page).getByRole('navigation', { name: 'Workspace views' });

  await rail.getByRole('button', { name: 'Development' }).focus();
  await page.keyboard.press('j');
  await expect(rail.getByRole('button', { name: 'To-dos, 1 due today' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('output')).toHaveText('/todos');
});
