import type { Locator } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

// Stays in Chrome: truncation is layout.

const FIXTURE = new URL('./RunHeader.fixture.tsx', import.meta.url);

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

    await link.click();
    await expect(title.getByRole('status')).toHaveText("GLaDOS isn't answering.");
  });
});

test('desktop focus mode lays the title and linked ticket inline and truncates the ticket summary first', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  const heading = page.locator('[aria-label="Focus title"]');
  const summary = heading.locator('[data-run-title]');
  const meta = heading.locator('.run-title-meta');
  const detail = meta.locator('.run-title-detail');

  await expect(meta).toHaveAttribute(
    'title',
    'AP-5457 · CI i18n job silently fails to commit translations since the @formatjs/cli-lib 9 upgrade',
  );
  await expect(page.locator('[aria-label="Focus plain title"] .run-title-meta')).toHaveCount(0);

  const metrics = () =>
    heading.evaluate((node) => {
      const measure = (selector: string) => {
        const element = node.querySelector<HTMLElement>(selector)!;
        const rect = element.getBoundingClientRect();

        return {
          bottom: rect.bottom,
          left: rect.left,
          right: rect.right,
          clipped: element.scrollWidth > element.clientWidth + 1,
        };
      };

      return {
        headingRight: node.getBoundingClientRect().right,
        summary: measure('[data-run-title]'),
        key: measure('.run-title-meta .mono'),
        detail: measure('.run-title-detail'),
      };
    });

  const wide = await metrics();

  expect(Math.abs(wide.summary.bottom - wide.key.bottom)).toBeLessThan(6);
  expect(wide.summary.right).toBeLessThan(wide.key.left);
  expect(wide.summary.clipped).toBe(false);
  expect(wide.key.clipped).toBe(false);
  expect(wide.detail.clipped).toBe(false);

  await heading.evaluate((node: HTMLElement) => {
    node.style.width = '420px';
  });

  const medium = await metrics();

  expect(medium.summary.clipped).toBe(false);
  expect(medium.key.clipped).toBe(false);
  expect(medium.detail.clipped).toBe(true);

  await heading.evaluate((node: HTMLElement) => {
    node.style.width = '180px';
  });

  const narrow = await metrics();

  expect(narrow.summary.clipped).toBe(true);
  expect(narrow.key.clipped).toBe(false);
  expect(narrow.key.right).toBeLessThanOrEqual(narrow.headingRight + 1);
  await expect(detail).toHaveAttribute(
    'title',
    'AP-5457 · CI i18n job silently fails to commit translations since the @formatjs/cli-lib 9 upgrade',
  );
  await expect(detail).toHaveCSS('text-overflow', 'ellipsis');
  await expect(summary).toHaveCSS('text-overflow', 'ellipsis');
});
