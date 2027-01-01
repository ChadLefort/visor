import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { sidebarRoutesBackend } from '~/web/shell/sidebar-routes-backend.fixture';

const QUERY = '?working';

test.use({ viewport: { width: 1280, height: 900 } });

const banner = (page: Page, name: string) =>
  page.locator(`.desktop-ticket-sidebar .project-group[aria-label="${name}"] .project-row`);

const tally = (row: Locator) => row.locator('.project-tally');

const layout = (row: Locator) =>
  row.evaluate((element) => ({
    overflows: element.scrollWidth > element.clientWidth,
    name: element.querySelector('.project-name')?.clientWidth ?? 0,
    buttons: [...element.querySelectorAll(':scope > .project-new')].map((button) =>
      Math.round(button.getBoundingClientRect().width),
    ),
  }));

test.beforeEach(async ({ page, openFixture }) => {
  await fakeBackend(page, sidebarRoutesBackend(QUERY).handleRequest);
  await openFixture(new URL('../../shell/SidebarRoutes.fixture.tsx', import.meta.url), {
    search: QUERY,
  });
  await expect(page.locator('output')).toHaveText('/work');
  await expect(banner(page, 'bookshop')).toBeVisible();

  for (const name of ['bookshop', 'scripts']) {
    await banner(page, name).locator('.project-name').click();
    await expect(banner(page, name).getByRole('button', { name, exact: true })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  }

  await page.mouse.move(1200, 880);
});

for (const width of [240, 360]) {
  test(`a folded project shows its count beside its buttons in ${width}px`, async ({ page }) => {
    await page.locator('.desktop-ticket-sidebar .sidebar').evaluate((sidebar: HTMLElement, to) => {
      sidebar.style.width = `${to}px`;
    }, width);

    const row = banner(page, 'bookshop');

    await expect(tally(row)).toHaveAccessibleName('2 working');
    await expect(tally(banner(page, 'scripts'))).toHaveAccessibleName('1 working');

    const shown = await layout(row);

    expect(shown).toMatchObject({ overflows: false, buttons: [28, 28] });
    expect(shown.name).toBeGreaterThan(20);
  });
}

test('opening a project drops its count for its rows, and folding it again counts them', async ({
  page,
}) => {
  const row = banner(page, 'bookshop');
  const toggle = row.getByRole('button', { name: 'bookshop', exact: true });

  await row.locator('.project-name').click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(tally(row)).toHaveCount(0);

  await row.locator('.project-name').click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  await expect(tally(row)).toBeVisible();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('the banner shows full-size buttons beside its count', async ({ page }) => {
    const row = banner(page, 'bookshop');

    await expect(tally(row)).toBeVisible();
    expect(await layout(row)).toMatchObject({ buttons: [44, 44], overflows: false });
  });
});

test('Working rows carry their project’s icon', async ({ page }) => {
  const working = page.locator('.desktop-ticket-sidebar').getByRole('grid', { name: 'Working' });
  const row = working.getByRole('row').filter({ hasText: 'Fix the conflicts' });
  const scripts = working.getByRole('row').filter({ hasText: 'Rotate the backup keys' });

  await expect(row.getByRole('img', { name: 'bookshop' })).toBeVisible();
  await expect(scripts.getByRole('img', { name: 'scripts' })).toBeVisible();
});

test('a folded project spins its badge, and its running chats stay in Working alone', async ({
  page,
}) => {
  const sidebar = page.locator('.desktop-ticket-sidebar');
  const working = sidebar.getByRole('grid', { name: 'Working' });
  const group = sidebar.locator('.project-group[aria-label="bookshop"]');
  const row = banner(page, 'bookshop');
  const workingRow = working.getByRole('row').filter({ hasText: 'Fix the conflicts' });

  await expect(tally(row).locator('.loading-ring')).toBeVisible();
  await expect(tally(row).locator('.working-pet')).toHaveCount(0);

  await workingRow.click();
  await expect(workingRow).toHaveClass(/selected/);
  await row.locator('.project-name').click();
  await expect(row.getByRole('button', { name: 'bookshop', exact: true })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await expect(group.getByRole('row')).toHaveCount(0);
});
