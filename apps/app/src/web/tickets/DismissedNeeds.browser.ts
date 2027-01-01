import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { sidebarRoutesBackend } from '~/web/shell/sidebar-routes-backend.fixture';

const QUERY = '?handoffs';

const row = (page: Page, list: string, key: string) =>
  page
    .getByRole('grid', { name: list })
    .getByRole('row')
    .filter({ has: page.locator('.row-note', { hasText: new RegExp(`^${key}$`) }) });

const columns = async (page: Page, row: Locator, other: Locator) => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  return row.evaluate(
    (first, second) =>
      [first, second].map((element) => {
        const box = (selector: string) => element.querySelector(selector)?.getBoundingClientRect();

        const [row, key, mark, summary, note] = [
          element.getBoundingClientRect(),
          box('.row-note'),
          box('.row-mark svg'),
          box('.ticket-summary'),
          box('.row-about'),
        ];

        return {
          height: Math.round(row.height),
          key: key && Math.round(key.left - row.left),
          mark: mark && Math.round(mark.left - row.left),
          summary: summary && Math.round(summary.left - row.left),
          note: note && Math.round(note.left - row.left),
          noteHeight: note && Math.round(note.height),
        };
      }),
    await other.elementHandle(),
  );
};

test.use({ viewport: { width: 1280, height: 900 } });

test('a dismissed row keeps the icon, key, action and title columns of the rows above', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, sidebarRoutesBackend(QUERY).handleRequest);
  await openFixture(new URL('../shell/SidebarRoutes.fixture.tsx', import.meta.url), {
    search: QUERY,
  });
  await page.getByRole('button', { name: /^Show \d+ more$/ }).click();
  await expect(row(page, 'Needs you', 'PROJ-11')).toBeVisible();
  await row(page, 'Needs you', 'PROJ-11').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Dismiss', exact: true }).click();
  await expect(row(page, 'Needs you', 'PROJ-11')).toHaveCount(0);
  await page.getByRole('button', { name: 'Show dismissed (1)' }).click();

  const dismissed = row(page, 'Dismissed', 'PROJ-11');

  await expect(dismissed).toBeVisible();
  await expect(dismissed.locator('.row-note')).toHaveText('PROJ-11');
  await expect(dismissed.locator('.row-about')).toHaveText('Dismissed until it changes');

  const [live, shown] = await columns(page, row(page, 'Needs you', 'PROJ-12'), dismissed);

  expect(live?.key).not.toBeUndefined();
  expect(shown).toEqual(live);
});
