import { expect, test } from '~/web/shell/sidebar-routes-page.fixture';

// Native focus and the box's place over the title need a real browser; renaming and Escape are in
// RenameChat.test.tsx.
test('opens the rename box focused on the whole name, just over the row title', async ({
  page,
  openSidebar,
}) => {
  const summary = 'Standup';

  await openSidebar('', { width: 1280, height: 800 });

  const row = page
    .locator('.desktop-ticket-sidebar [role="row"]')
    .filter({ has: page.locator('.ticket-summary').getByText(summary, { exact: true }) });

  await row.click({ button: 'right' });
  await expect(page.locator('.popover.context-menu')).toBeVisible();
  await page.getByRole('menuitem', { name: 'Rename', exact: true }).click();

  // The box opens just over the row's title, on the whole name so typing replaces it.
  const name = page.locator('.rename-chat-box input');

  await expect(name).toBeFocused();
  await expect(name).toHaveValue(summary);
  await expect
    .poll(() =>
      name.evaluate((input: HTMLInputElement) => [input.selectionStart, input.selectionEnd]),
    )
    .toEqual([0, summary.length]);

  const box = page.locator('.rename-chat-box');
  const title = row.locator('.ticket-summary');

  await expect
    .poll(async () => {
      const [over, under] = await Promise.all([box.boundingBox(), title.boundingBox()]);

      return !!over && !!under && over.y + over.height <= under.y;
    })
    .toBe(true);
});
