import type { Page } from '@playwright/test';

import { expect, openNavigation, sidebarRoot, test } from '@/web/shell/sidebar-routes-page.fixture';

// Real keys, the Vim pane engine and a phone's layout need a browser; RunFold.test.tsx covers which
// rows fold where and what a press opens.

const needsYou = (page: Page) => sidebarRoot(page).getByRole('grid', { name: 'Needs you' });

const row = (page: Page, name: string | RegExp) => needsYou(page).getByRole('row', { name });

const ORCHESTRATOR = /^Rework the chamber loader/;

const RUNS = [
  'Update the loader tests, a run of Rework the chamber loader',
  'Split the loader into modules, a run of Rework the chamber loader',
  'Port the chamber fixtures, a run of Rework the chamber loader, in fixtures',
  'Write the migration notes on Tower, a run of Rework the chamber loader',
];

test('the arrow keys walk from an orchestrator through its runs like any rows', async ({
  page,
  openSidebar,
}) => {
  await openSidebar('?runs');
  await row(page, ORCHESTRATOR).focus();

  for (const name of RUNS) {
    await page.keyboard.press('ArrowDown');
    await expect(row(page, name)).toBeFocused();
  }

  await page.keyboard.press('ArrowUp');
  await expect(row(page, RUNS[2]!)).toBeFocused();

  // Shift and the arrows pick rows, but the run on another instance isn't one to pick.
  await page.keyboard.press('Shift+ArrowDown');
  await expect(row(page, RUNS[3]!)).toBeFocused();
  await expect(row(page, RUNS[3]!)).not.toHaveAttribute('aria-selected', 'true');
});

test('j and k walk through the runs with Vim on, and Enter opens one', async ({
  page,
  openSidebar,
}) => {
  await openSidebar('?runs&vim');
  await row(page, ORCHESTRATOR).focus();
  await page.keyboard.press('j');
  await expect(row(page, RUNS[0]!)).toBeFocused();
  await page.keyboard.press('j');
  await expect(row(page, RUNS[1]!)).toBeFocused();
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(row(page, RUNS[3]!)).toBeFocused();
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await page.keyboard.press('k');
  await expect(row(page, RUNS[0]!)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('output')).toHaveText(/\/chat-loader-tests$/);
});

test.describe('on a phone', () => {
  test.use({ hasTouch: true });

  test('the runs and the pill are tall enough to tap, and nothing scrolls sideways', async ({
    page,
    openSidebar,
  }) => {
    await openSidebar('?runs', { width: 390, height: 844 });
    await openNavigation(page);

    for (const name of RUNS) {
      const box = await row(page, name).boundingBox();

      expect(box?.height).toBeGreaterThanOrEqual(44);
    }

    const pill = needsYou(page).getByRole('button', { name: '4 runs' });

    await pill.tap();
    await expect(pill).toHaveAttribute('aria-expanded', 'false');
    await expect(row(page, RUNS[0]!)).toHaveCount(0);

    const content = sidebarRoot(page).locator('.sidebar-route-content, .sidebar-priority');

    for (const element of await content.all())
      expect(await element.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true);
  });
});
