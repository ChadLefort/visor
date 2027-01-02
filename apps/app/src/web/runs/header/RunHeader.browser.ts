import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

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
  await page.setViewportSize({ width: 600, height: 800 });

  const link = page.locator('[aria-label="Linked chat"] .linked-from');

  await expect(link).toContainText(/^from.*Audit the staging/);
  await expect(link.getByRole('img', { name: 'GLaDOS' })).toHaveAttribute('title', 'GLaDOS');
  expect(await truncated(link)).toBe(true);
});

const WORKFLOW = '[aria-label="Workflow"]';

const headerBoxes = (page: Page) =>
  page.locator(WORKFLOW).evaluate((section) => {
    const box = (selector: string) => section.querySelector(selector)!.getBoundingClientRect();
    const title = box('h1');
    const links = box('.run-links');
    const tools = box('.run-header-tools');

    return {
      height: box('.run-header').height,
      under: links.top >= title.bottom,
      clear: links.right <= tools.left || links.top >= tools.bottom,
    };
  });

test('a title line and one line under it, and a narrow header drops the stage name first', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1000, height: 800 });

  const control = page.locator(WORKFLOW).getByRole('button', { name: /^Stage Plan/ });

  await expect(control.locator('.stage-control-name')).toBeVisible();

  const wide = await headerBoxes(page);

  expect(wide.under && wide.clear).toBe(true);
  expect(wide.height).toBeLessThanOrEqual(80);

  await page.setViewportSize({ width: 380, height: 800 });
  await expect(control.locator('.stage-control-name')).toBeHidden();
  await expect(control.locator('.stage-control-state, .stage-control-count')).toBeVisible();
  expect((await headerBoxes(page)).clear).toBe(true);
  await expect(page.locator(WORKFLOW).getByRole('group', { name: 'Linked' })).toBeVisible();
});

const linksOverlap = (page: Page) =>
  page.locator('.run-links').evaluateAll((rows) =>
    rows.map((row) => {
      const spans = [...row.children].map((child) => {
        const boxes = [child, ...child.querySelectorAll('button, svg, button > span')]
          .map((part) => part.getBoundingClientRect())
          .filter(({ width }) => width > 0);

        return {
          left: Math.min(...boxes.map(({ left }) => left)),
          right: Math.max(...boxes.map(({ right }) => right)),
        };
      });

      const end = row.getBoundingClientRect().right;

      return spans.some(({ right }, index) => right > (spans[index + 1]?.left ?? end + 1));
    }),
  );

const CHECKLIST = 'Checklist, 0 of 3 done';

for (const width of [280, 390, 900]) {
  test(`a long linked title leaves the checklist clear at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });

    const header = page.locator('[aria-label="Checklist"]');

    await expect(header.getByRole('button', { name: CHECKLIST })).toBeVisible();
    await expect(header.getByRole('button', { name: '1 linked' })).toBeVisible();
    expect(await linksOverlap(page)).toEqual([false, false, false]);
  });
}

test('with Vim on, j and k walk the checklist from the moment it opens', async ({
  page,
  openFixture,
}) => {
  await openFixture(FIXTURE, { search: '?vim' });
  await page.getByRole('button', { name: CHECKLIST }).focus();
  await page.keyboard.press('Enter');

  const row = (name: string) =>
    page.getByRole('dialog', { name: 'Checklist' }).locator(`[aria-label^="${name}"]`);

  await expect(row('Pack the cubes')).toBeVisible();
  await page.keyboard.press('j');
  await expect(row('Pack the cubes')).toBeFocused();
  await page.keyboard.press('j');
  await expect(row('Label the boxes')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('One label for each.')).toBeVisible();
  await page.keyboard.press('Shift+G');
  await expect(row('Ship them')).toBeFocused();
  await page.keyboard.press('k');
  await expect(row('Label the boxes')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: CHECKLIST })).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true });

  test('the line under the title says where the chat came from', async ({ page }) => {
    const header = page.locator('[aria-label="Linked chat"]');
    const link = header.locator('.linked-from');

    await expect(link).toContainText('Audit the staging');
    await expect(link.getByRole('img', { name: 'GLaDOS' })).toBeVisible();
    expect(await truncated(link)).toBe(true);

    await link.click();
    await expect(header.getByRole('status')).toHaveText("GLaDOS isn't answering.");
  });
});
