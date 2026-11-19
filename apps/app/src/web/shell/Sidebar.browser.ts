// In a real browser: compact rows show a ticket's whole key, however long its project key is, and
// the rail's Todos count sits in its button's corner, on a desktop and in a phone's sheet.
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

// The Todos button's count: what it shows, and whether its badge sits in the button's top right
// corner, as laid out.
const dueBadge = (page: Page) =>
  sidebarRoot(page)
    .getByRole('button', { name: 'Todos, 1 due today' })
    .evaluate((button) => {
      const badge = button.querySelector('.workspace-nav-count');
      const outer = button.getBoundingClientRect();
      const inner = badge?.getBoundingClientRect();

      return {
        text: badge?.textContent,
        corner:
          !!inner &&
          inner.width > 0 &&
          inner.top >= outer.top &&
          inner.right <= outer.right &&
          inner.left >= outer.left + outer.width / 2 &&
          inner.bottom <= outer.top + outer.height / 2,
      };
    });

// Each view's button and Settings, by where their middles sit across the rail, and whether the
// views' column is wider than the rail, which would let it scroll sideways.
const railCenters = (page: Page) =>
  sidebarRoot(page)
    .locator('.sidebar-rail')
    .evaluate((rail) => {
      const middle = (element: Element) => {
        const { left, width } = element.getBoundingClientRect();

        return Math.round(left + width / 2);
      };

      const views = rail.querySelector('.workspace-views');

      return {
        centers: [
          ...new Set([...rail.querySelectorAll('.workspace-nav, .sidebar-settings')].map(middle)),
        ],
        overflow: views ? views.scrollWidth - views.clientWidth : -1,
      };
    });

for (const width of [1280, 390])
  test(`the rail counts the todos due today on Todos, at ${width}px`, async ({
    page,
    openSidebar,
  }) => {
    await openSidebar('?calendar', { width, height: 900 });
    await openNavigation(page);

    const rail = sidebarRoot(page).getByRole('navigation', { name: 'Workspace views' });

    await expect(rail.getByRole('button', { name: 'Todos, 1 due today' })).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Development' })).toBeVisible();
    expect(await dueBadge(page)).toEqual({ text: '1', corner: true });
    expect(await railCenters(page)).toEqual({ centers: [expect.any(Number)], overflow: 0 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await capture(page, `todos-rail-count-${width}`);
  });

test('with Vim, j steps from Development to Todos, which says its count and opens', async ({
  page,
  openSidebar,
}) => {
  await openSidebar('?calendar&vim', { width: 1280, height: 900 });

  const rail = sidebarRoot(page).getByRole('navigation', { name: 'Workspace views' });

  await rail.getByRole('button', { name: 'Development' }).focus();
  await page.keyboard.press('j');
  await expect(rail.getByRole('button', { name: 'Todos, 1 due today' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('output')).toHaveText('/todos');
});
