import type { Page } from '@playwright/test';
import { typeSequence } from '@visor/testing/browser.fixture';

import { expect, test } from '@/web/shell/sidebar-routes-page.fixture';

// The Vim keys act only on trusted presses, which only a real browser sends; the rest of the
// selection is in Selection.test.tsx.
const SIDEBAR = '.desktop-ticket-sidebar';

const row = (page: Page, summary: string) =>
  page
    .locator(`${SIDEBAR} [role="row"]`)
    .filter({ has: page.locator('.ticket-summary').getByText(summary, { exact: true }) });

// Rows shown as picked: a row a plain press opened is only the open page.
const picked = (page: Page) =>
  page.locator(
    `${SIDEBAR} .conversation-list:not([data-opened]) [role="row"][aria-selected="true"]`,
  );

const focusedSummary = (page: Page) => page.locator(':focus .ticket-summary');

test('steps through sidebar rows with Vim keys without picking them, and opens one with Enter', async ({
  page,
  openSidebar,
}) => {
  await openSidebar('?vim');
  await row(page, 'Approve implementation').click();
  await expect(page.locator('output')).toHaveText('/development/local-approval');
  await page.keyboard.press('j');
  await expect(focusedSummary(page)).toHaveText('Resolve blocker');
  // G and gg go to the last and first stops in the whole pane, across sections.
  await page.keyboard.press('Shift+G');
  await expect(page.locator(':focus')).toContainText('Snoozed response');
  await typeSequence(page, 'gg');
  await expect(page.locator(':focus')).toHaveText(/^Needs you/);
  await page.keyboard.press('j');
  await expect(focusedSummary(page)).toHaveText('Approve implementation');
  await page.keyboard.press('j');
  await page.keyboard.press('j');
  await expect(focusedSummary(page)).toHaveText('Waiting for direction');
  await expect(picked(page)).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.locator('output')).toHaveText('/development/local-waiting');
});
