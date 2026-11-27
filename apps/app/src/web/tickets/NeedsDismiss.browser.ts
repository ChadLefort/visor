import { expect, test } from '@/web/shell/sidebar-routes-page.fixture';

// Vim's j and k need layout, and the menu's focus is native; the rest is in NeedsDismiss.test.tsx.
test('opens the menu from the keyboard in Vim mode and picks from it', async ({
  page,
  openSidebar,
}) => {
  const backend = await openSidebar('?handoffs&calendar&vim', { width: 1280, height: 900 });

  const row = (text: string) =>
    page.getByRole('grid', { name: 'Needs you' }).getByRole('row').filter({ hasText: text });

  const count = page.locator('.sidebar-priority .ticket-heading .subtle-count');
  const before = Number(await count.textContent());

  // j and k reach Needs you rows like any other; the menu key opens the focused row's menu.
  await row('Water the plants').focus();
  await page.keyboard.press('j');
  await expect(row('Approve implementation')).toBeFocused();
  await page.keyboard.press('k');
  await expect(row('Water the plants')).toBeFocused();
  await page.keyboard.press('Shift+F10');

  const items = page.locator('[role="menu"][aria-label="Actions"] [role="menuitem"]');

  await expect(items).toHaveCount(2);
  // The menu takes focus, so arrows and Enter pick from it.
  await expect(items.filter({ hasText: /^Dismiss$/ })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.filter({ hasText: "Don't suggest this" })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(row('Water the plants')).toHaveCount(0);
  await expect(count).toHaveText(String(before - 1));
  expect(backend.dismissals()).toMatchObject([
    { mode: 'mute', key: 'mute:todo:todo-12345678-1234-4234-8234-123456789abc' },
  ]);
  await expect(page.getByRole('alertdialog', { name: 'Not suggesting' })).toContainText(
    'Water the plants',
  );
});
