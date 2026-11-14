// In a real browser: compact rows show a ticket's whole key, however long its project key is.
import { expect, test } from '@visor/testing/browser.fixture';

const SIDEBAR = new URL('./Sidebar.fixture.tsx', import.meta.url);

test.use({ viewport: { width: 1280, height: 900 } });

test('a narrow compact sidebar shows the whole of a key longer than two letters', async ({
  page,
  openFixture,
}) => {
  await openFixture(SIDEBAR, { search: '?density=compact' });
  await expect(page.locator('.sidebar[data-cards=compact]')).toBeAttached();
  await page.locator('.sidebar').evaluate((sidebar: HTMLElement) => {
    sidebar.style.width = '260px';
  });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const row = page.locator('.ticket-item').filter({ hasText: 'Long key fixture' });
  const key = row.locator('.ticket-item-top > .mono');

  await expect(key).toHaveText('TEST-412');
  // An ellipsis leaves the text wider than the box that shows it.
  expect(await key.evaluate((element) => element.scrollWidth - element.clientWidth)).toBe(0);
  await expect(row.locator('.ticket-summary')).toBeVisible();
});
