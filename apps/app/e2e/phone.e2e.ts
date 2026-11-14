import { expect, test, visit } from './demo.fixture';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

test('a phone shows a ticket without the sidebar or sideways scrolling', async ({ page }) => {
  await visit(page, '/development/TEST-429');

  await expect(
    page.getByRole('heading', { level: 2, name: /^Update the footer year/ }),
  ).toBeVisible();

  // The navigation sidebar folds away behind the menu rather than squeezing the ticket.
  const sidebar = page.locator('aside', { hasText: 'Needs you' });

  await expect(sidebar).toBeAttached();
  await expect(sidebar).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();

  const width = await page.evaluate(() => document.documentElement.scrollWidth);

  expect(width).toBeLessThanOrEqual(390);
});
