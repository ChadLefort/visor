import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';

const box = (page: Page) => page.locator('.activity-output');

const toEnd = (page: Page) =>
  box(page).evaluate((element) =>
    Math.round(element.scrollHeight - element.scrollTop - element.clientHeight),
  );

const press = (page: Page, name: string) => page.getByRole('button', { name }).click();

test.use({ viewport: { width: 900, height: 860 } });

test('an open call follows its output until the reader scrolls up, and again from the end', async ({
  page,
  openFixture,
}) => {
  await openFixture(new URL('./OutputBox.fixture.tsx', import.meta.url));
  await page.locator('summary').click();
  await expect(box(page)).toContainText('line 60');
  expect(await toEnd(page)).toBe(0);

  await press(page, 'More output');
  await expect(box(page)).toContainText('line 80');
  expect(await toEnd(page)).toBe(0);

  await box(page).hover();
  await page.mouse.wheel(0, -300);
  await expect.poll(() => toEnd(page)).toBe(300);
  await press(page, 'More output');
  await expect(box(page)).toContainText('line 100');
  expect(await toEnd(page)).toBeGreaterThan(300);

  await box(page).hover();
  await page.mouse.wheel(0, 5000);
  await expect.poll(() => toEnd(page)).toBe(0);
  await press(page, 'More output');
  await expect(box(page)).toContainText('line 120');
  expect(await toEnd(page)).toBe(0);

  await press(page, 'Finish');
  await expect(page.locator('.activity-state')).toHaveAttribute('data-state', 'output');
  expect(await toEnd(page)).toBe(0);
});

test('a finished call opens at its first line', async ({ page, openFixture }) => {
  await openFixture(new URL('./OutputBox.fixture.tsx', import.meta.url));
  await press(page, 'Finish');
  await page.locator('summary').click();
  await expect(box(page)).toContainText('line 60');
  expect(await box(page).evaluate((element) => element.scrollTop)).toBe(0);
});
