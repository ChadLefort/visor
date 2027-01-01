import type { Page } from '@playwright/test';
import { expect, fakeBackend, keepScreen, test } from '@visor/testing/browser/browser.fixture';

import { newTabBackend } from './new-tab/new-tab-backend.fixture';

const FIXTURE = new URL('./new-tab/NewTabPane.fixture.tsx', import.meta.url);

const rowOf = (page: Page) =>
  page.locator('.browser-toolbar').evaluate((bar) => {
    const boxes = [...bar.querySelectorAll('button, input')].map((item) =>
      item.getBoundingClientRect(),
    );

    const middles = boxes.map(({ top, height }) => Math.round(top + height / 2));

    return {
      rows: Math.max(...middles) - Math.min(...middles) <= 2 ? 1 : 2,
      past: bar.scrollWidth - bar.clientWidth,
      address: bar.querySelector('input')?.getBoundingClientRect().width ?? 0,
    };
  });

for (const width of [320, 420, 900]) {
  test(`navigation, address and tools share one row at ${width}`, async ({ page, openFixture }) => {
    await fakeBackend(page, newTabBackend().handleRequest);
    await page.setViewportSize({ width, height: 700 });
    await openFixture(FIXTURE, { search: '?pages=1' });
    await expect(page.getByRole('combobox', { name: 'Browser address' })).toBeVisible();
    await expect(page.locator('.browser-tabs')).toHaveCount(0);

    const { rows, past, address } = await rowOf(page);

    expect(rows).toBe(1);
    expect(past).toBe(0);
    expect(address).toBeGreaterThan(90);

    await page.getByRole('button', { name: 'More browser actions' }).click();

    for (const name of ['Forward', 'Capture the page for Visor']) {
      await expect(page.getByRole('menuitem', { name })).toHaveCount(width < 520 ? 1 : 0);
    }

    await expect(page.getByRole('menuitem', { name: 'New tab' })).toBeVisible();
    await keepScreen(page, `browser-bar-${width}`);
  });
}

test('tabs get their own row once a second one is open', async ({ page, openFixture }) => {
  await fakeBackend(page, newTabBackend().handleRequest);
  await openFixture(FIXTURE, { search: '?pages=2' });
  await expect(page.getByRole('radio', { name: 'Chamber 1' })).toBeVisible();
  await page.getByRole('radio', { name: 'Chamber 1' }).hover();
  await expect(page.getByRole('button', { name: 'Close Chamber 1' })).toBeVisible();
  await keepScreen(page, 'browser-bar-tabs');
});

test('tabs fold into one menu in a narrow pane', async ({ page, openFixture }) => {
  await fakeBackend(page, newTabBackend().handleRequest);
  await page.setViewportSize({ width: 420, height: 700 });
  await openFixture(FIXTURE, { search: '?pages=2' });

  await page.getByRole('button', { name: 'Browser tabs' }).click();
  await expect(page.getByRole('menuitemradio', { name: 'Chamber 1' })).toBeVisible();
  await keepScreen(page, 'browser-bar-tab-menu');
});
