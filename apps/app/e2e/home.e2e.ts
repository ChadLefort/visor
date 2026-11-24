import { expect, test, visit } from './demo.fixture';

test('Home greets the owner and opens what needs them', async ({ page }) => {
  await visit(page, '/');

  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole('heading', { level: 1, name: /, Chell$/ })).toBeVisible();

  const needs = page.getByRole('main').getByRole('region', { name: 'Needs you' });

  await expect(needs.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  // The demo's meetings and its overdue todo lead, on the server's clock as on the page's.
  await expect(
    needs.getByRole('button', { name: /Overdue Follow up on the mobile screenshots/ }),
  ).toBeVisible();

  await needs.getByRole('link', { name: /Fix the login redirect loop/ }).click();

  await expect(page).toHaveURL(/\/development\/TEST-428$/);
});
