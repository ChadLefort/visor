import { expect, test, visit } from './demo.fixture';
import { firstPicks } from './visual/capture.fixture';

test('Home greets the owner and opens what needs them', async ({ page }) => {
  await firstPicks(page);
  await visit(page, '/');

  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole('heading', { level: 1, name: /, Chell$/ })).toBeVisible();

  const needs = page.getByRole('main').getByRole('region', { name: 'Needs you' });

  await expect(needs.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  await expect(
    needs.getByRole('button', { name: /Overdue Follow up on the mobile screenshots/ }),
  ).toBeVisible();

  await needs.getByRole('link', { name: /Fix the login redirect loop/ }).click();

  await expect(page).toHaveURL(/\/work\/TEST-428$/);
});
