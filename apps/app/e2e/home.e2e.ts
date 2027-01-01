import { expect, test, visit } from './demo.fixture';
import { firstPicks } from './visual/capture.fixture';

test('Home greets the owner and opens what needs them', async ({ page }) => {
  await firstPicks(page);
  await visit(page, '/');

  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole('heading', { level: 1, name: /, Chell$/ })).toBeVisible();

  await page
    .getByRole('grid', { name: 'Needs you' })
    .getByRole('row', { name: /Fix the login redirect loop/ })
    .click();

  await expect(page).toHaveURL(/\/work\/TEST-428$/);
});
