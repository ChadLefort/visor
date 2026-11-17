import type { Locator } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

// Stays in Chrome: truncation is layout.

const FIXTURE = new URL('./RunHeader.fixture.tsx', import.meta.url);

// The link's words end in an ellipsis inside the link, and the link stays inside its row.
const truncated = (link: Locator) =>
  link.evaluate((button) => {
    const text = button.querySelector('.linked-from-text');
    const row = button.parentElement?.getBoundingClientRect();

    return (
      !!text &&
      !!row &&
      text.scrollWidth > text.clientWidth &&
      getComputedStyle(text).textOverflow === 'ellipsis' &&
      text.getBoundingClientRect().right <= button.getBoundingClientRect().right + 1 &&
      button.getBoundingClientRect().right <= row.right + 1
    );
  });

test.beforeEach(async ({ page, openFixture }) => {
  // Asked right before opening the chat there: GLaDOS doesn't answer.
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/instances/status'
      ? Response.json({ online: false })
      : undefined,
  );
  await openFixture(FIXTURE);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
});

test("the run header's origin link ends its long title with an ellipsis", async ({ page }) => {
  const link = page.locator('[aria-label="Desktop header"] .linked-from');

  await expect(link).toContainText(/^from.*Audit the staging/);
  await expect(link.getByRole('img', { name: 'GLaDOS' })).toHaveAttribute('title', 'GLaDOS');
  expect(await truncated(link)).toBe(true);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true });

  test("the conversation's title line under the summary says where the chat came from", async ({
    page,
  }) => {
    const title = page.locator('[aria-label="Phone title"] .run-title');
    const link = title.locator('.run-title-meta .linked-from');

    await expect(link).toBeVisible();
    await expect(link).toContainText('Audit the staging');
    await expect(link.getByRole('img', { name: 'GLaDOS' })).toBeVisible();
    expect(await truncated(link)).toBe(true);

    // GLaDOS doesn't answer, and the title says so rather than doing nothing.
    await link.click();
    await expect(title.getByRole('status')).toHaveText("GLaDOS isn't answering.");
  });
});
