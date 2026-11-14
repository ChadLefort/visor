import { expect, test, visit } from './demo.fixture';

test('Home greets the owner and opens what needs them', async ({ page }) => {
  await visit(page, '/');

  await expect(page).toHaveURL(/\/chat$/);
  await expect(page.getByRole('heading', { level: 1, name: /, Chell$/ })).toBeVisible();

  const needs = page.getByRole('main').getByRole('region', { name: 'Needs you' });

  await expect(needs.getByRole('heading', { name: 'Needs you' })).toBeVisible();
  await expect(needs.getByText('Follow up on the mobile screenshots')).toBeVisible();

  await needs.getByRole('link', { name: /Draft a short changelog entry for this week/ }).click();

  await expect(page).toHaveURL(/\/chat\/chat-/);
  await expect(
    page
      .getByRole('region', { name: 'Conversation messages' })
      .getByText('Draft a short changelog entry for this week.')
      .first(),
  ).toBeVisible();
});
