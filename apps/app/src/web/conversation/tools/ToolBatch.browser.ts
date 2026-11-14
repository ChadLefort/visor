import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

// Visibility by CSS, overflow, scroll position, computed colors and sizes need a browser;
// ToolBatch.test.tsx covers when the batch opens and folds, and the full screen view.

const batch = (page: Page) =>
  page
    .locator('.tool-batch')
    .filter({ has: page.locator('.tool-batch-toggle') })
    .first();

const rows = (page: Page) => batch(page).locator('.tool-activity');

const shownRows = (page: Page) =>
  rows(page).evaluateAll(
    (elements) => elements.filter((row) => row.getBoundingClientRect().height > 0).length,
  );

const select = async (page: Page, scenario: string) => {
  const button = page
    .getByRole('navigation', { name: 'Batch scenarios' })
    .getByRole('button', { name: scenario, exact: true });

  await button.click();
  await expect(button).toHaveAttribute('aria-pressed', 'true');
};

/** Saves the batch to BATCH_SCREENSHOT_DIR when that's set, to check the look by eye. */
const capture = async (page: Page, name: string) => {
  const directory = process.env.BATCH_SCREENSHOT_DIR;

  if (!directory) return;

  await batch(page).evaluate((element) => element.scrollIntoView({ block: 'center' }));
  await page.screenshot({ path: `${directory}/${name}.png` });
};

const open = async (page: Page, openFixture: (entry: URL) => Promise<void>) => {
  await openFixture(new URL('./ToolBatch.fixture.tsx', import.meta.url));
  await expect(page.locator('.tool-batch').first()).toBeAttached();
};

const openRow = (page: Page, name: string) =>
  rows(page)
    .filter({ has: page.locator('.activity-label').getByText(name, { exact: true }) })
    .locator('summary')
    .click();

test.describe('at 1100px', () => {
  test.use({ viewport: { width: 1100, height: 860 } });

  test('hides a folded batch’s earlier calls until they are opened', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await expect(batch(page).locator('.tool-batch-earlier')).toHaveText('Show 2 earlier');
    expect(await shownRows(page)).toBe(4);
    await expect(rows(page)).toHaveCount(6);
    await capture(page, 'working-desktop');
    await batch(page).locator('.tool-batch-earlier').click();
    await expect.poll(() => shownRows(page)).toBe(6);
    await capture(page, 'all-desktop');
  });

  test('holds the place of a reader scrolled up when the working batch folds', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);

    const timeline = page.locator('.timeline');
    const scrollTop = () => timeline.evaluate((element) => element.scrollTop);

    // A short wheel, as a reader scrolling up sends with the scroll it makes.
    await timeline.evaluate((element) => {
      element.dispatchEvent(new WheelEvent('wheel', { deltaY: -100, bubbles: true }));
      element.scrollTop = 120;
    });
    expect(await scrollTop()).toBe(120);
    await expect(page.locator('.latest-button')).toBeAttached();
    await select(page, 'replying');
    expect(await scrollTop()).toBe(120);
  });

  test('shows edits and reads with the code view colors, real line numbers and the editor button', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await openRow(page, 'Edit');
    await expect
      .poll(() =>
        page
          .locator('.edit-diff')
          .evaluate((diff) => diff.shadowRoot?.textContent?.includes('33') === true),
      )
      .toBe(true);
    expect(
      await page.locator('.edit-diff').evaluate((diff) => {
        const panel = document.body.appendChild(document.createElement('span'));

        panel.style.background = 'var(--panel)';

        const expected = getComputedStyle(panel).backgroundColor;

        panel.remove();

        return getComputedStyle(diff).backgroundColor === expected;
      }),
    ).toBe(true);
    await expect(page.locator('.activity-file-actions button').first()).toContainText(
      'Open file in VS Code',
    );
    await capture(page, 'edit-desktop');

    await openRow(page, 'Read');

    const code = page.locator('.tool-code[data-numbered]');

    await expect(code.locator('.line').first()).toBeAttached();
    await expect(code).toHaveCSS('counter-reset', 'tool-line 29');
    await expect(page.locator('.activity-notice')).toHaveText(
      '3 more lines in file. Use offset=32 to continue.',
    );
    await capture(page, 'read-desktop');
  });

  test('opens a tool call’s output over the whole window', async ({ page, openFixture }) => {
    await open(page, openFixture);
    await openRow(page, 'Read');
    await page.locator('.activity-expand').click();
    await expect(page.locator('.activity-output-full')).toBeAttached();
    expect(
      await page.locator('.diff-modal').evaluate((modal) => {
        const box = modal.getBoundingClientRect();

        return box.width === window.innerWidth && box.height === window.innerHeight;
      }),
    ).toBe(true);
  });
});

test.describe('at 390px', () => {
  test.use({ viewport: { width: 390, height: 860 } });

  test('fits an opened call on a phone', async ({ page, openFixture }) => {
    await open(page, openFixture);
    await rows(page).last().locator('summary').click();
    await expect(batch(page).locator('details[open] .activity-command')).toHaveText(
      '~/homelab $ docker compose config --quiet',
    );
    await capture(page, 'opened-phone');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
});
