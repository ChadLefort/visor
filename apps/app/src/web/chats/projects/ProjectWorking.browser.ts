// In a real browser at the sidebar's own width: the banner's count fits beside the project's name,
// and its buttons come back under a real pointer and focus. What it says is in ProjectWorking.test.tsx.
import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

import { sidebarRoutesBackend } from '~/web/shell/sidebar-routes-backend.fixture';

const QUERY = '?working';

test.use({ viewport: { width: 1280, height: 900 } });

const banner = (page: Page, name: string) =>
  page.locator(`.desktop-ticket-sidebar .project-group[aria-label="${name}"] .project-row`);

const layout = (row: Locator) =>
  row.evaluate((element) => {
    const box = (selector: string) => element.querySelector(selector)?.getBoundingClientRect();
    const row = element.getBoundingClientRect();
    const name = box('.project-name');
    const badge = box('.project-working');

    const buttons = [...element.querySelectorAll(':scope > .project-new')].map((button) =>
      Math.round(button.getBoundingClientRect().width),
    );

    return {
      overflows: element.scrollWidth > element.clientWidth,
      nameBeforeBadge: !badge || !name || name.right <= badge.left + 0.5,
      badgeInside: !badge || (badge.left >= row.left && badge.right <= row.right + 0.5),
      badgeWidth: badge ? Math.round(badge.width) : 0,
      buttons,
    };
  });

const announced = (row: Locator) =>
  row.getByText(/^\d+ chats? working$/).evaluate((element) => element.checkVisibility());

test.beforeEach(async ({ page, openFixture }) => {
  await fakeBackend(page, sidebarRoutesBackend(QUERY).handleRequest);
  await openFixture(new URL('../../shell/SidebarRoutes.fixture.tsx', import.meta.url), {
    search: QUERY,
  });
  await expect(page.locator('output')).toHaveText('/development');
  await page.locator('.desktop-ticket-sidebar .workspace-nav[aria-label="Projects"]').click();
  await expect(page.locator('output')).toHaveText('/projects');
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

test("the count fits in the banner in the buttons' place, and they come back on hover", async ({
  page,
}) => {
  const row = banner(page, 'bookshop');
  const badge = row.locator('.project-working');

  await expect(badge).toBeVisible();
  await expect(badge).toContainText('2 working');
  await expect(banner(page, 'scripts').locator('.project-working')).toContainText('1 working');

  const gap = await badge.locator('.project-working-word').evaluate((word) => {
    const count = document.createRange();

    count.selectNodeContents(word.previousSibling as Node);

    const letters = document.createRange();

    letters.setStart(word.firstChild as Node, 1);
    letters.setEnd(word.firstChild as Node, 2);

    return letters.getBoundingClientRect().left - count.getBoundingClientRect().right;
  });

  expect(gap).toBeGreaterThan(2);

  const counted = await layout(row);

  expect(counted).toMatchObject({ overflows: false, nameBeforeBadge: true, badgeInside: true });
  expect(counted.badgeWidth).toBeGreaterThan(40);
  expect(counted.buttons).toEqual([1, 1]);

  await row.locator('.project-name').hover();
  await expect.poll(async () => (await layout(row)).buttons).toEqual([28, 28]);

  const hovered = await layout(row);

  expect(hovered).toMatchObject({ overflows: false });
  expect(hovered.badgeWidth).toBeLessThanOrEqual(1);
  expect(await announced(row)).toBe(true);

  await page.mouse.move(1200, 880);
  await expect(badge).toBeVisible();
  expect((await layout(row)).buttons).toEqual([1, 1]);
});

test('Tab reaches the hidden buttons and shows them, and an open menu keeps them out', async ({
  page,
}) => {
  const row = banner(page, 'bookshop');
  const more = row.getByRole('button', { name: 'More actions for bookshop' });

  await row.getByRole('button', { name: 'bookshop', exact: true }).focus();
  await page.keyboard.press('Tab');
  await expect(row.getByRole('button', { name: 'New chat in bookshop' })).toBeFocused();
  expect(await layout(row)).toMatchObject({ buttons: [28, 28], badgeWidth: 1 });
  expect(await announced(row)).toBe(true);

  await page.keyboard.press('Tab');
  await expect(more).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
  expect((await layout(row)).buttons).toEqual([28, 28]);

  await page.keyboard.press('Escape');
  await expect(more).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(more).not.toBeFocused();
  await expect(row.locator('.project-working')).toBeVisible();
  expect((await layout(row)).buttons).toEqual([1, 1]);
});

test('opening a project drops its count for its rows, and folding it again counts them', async ({
  page,
}) => {
  const row = banner(page, 'bookshop');
  const toggle = row.getByRole('button', { name: 'bookshop', exact: true });
  const group = page.locator('.desktop-ticket-sidebar .project-group[aria-label="bookshop"]');

  await row.locator('.project-name').click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(row.locator('.project-working')).toHaveCount(0);
  await expect(group.getByRole('row').filter({ hasText: 'Fix the conflicts' })).toBeVisible();

  await row.locator('.project-name').click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(toggle).toBeFocused();
  await page.mouse.move(1200, 880);

  await expect(row.locator('.project-working')).toBeVisible();
  expect(await layout(row)).toMatchObject({ buttons: [1, 1], overflows: false });
  expect((await layout(row)).badgeWidth).toBeGreaterThan(40);
});

test('a narrow sidebar keeps the count to its number so the name still shows', async ({ page }) => {
  await page.locator('.desktop-ticket-sidebar .sidebar').evaluate((sidebar: HTMLElement) => {
    sidebar.style.width = '240px';
  });

  const row = banner(page, 'bookshop');

  await expect(row.locator('.project-working-word')).toBeHidden();
  await expect(row.locator('.project-working')).toContainText('2');
  expect(await layout(row)).toMatchObject({ overflows: false, nameBeforeBadge: true });
  expect(await row.locator('.project-name').evaluate((name) => name.clientWidth)).toBeGreaterThan(
    20,
  );
  expect(await announced(row)).toBe(true);
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('the banner shows full-size buttons beside a count without its word, since nothing hovers', async ({
    page,
  }) => {
    const row = banner(page, 'bookshop');
    const shown = await layout(row);

    expect(shown).toMatchObject({ buttons: [44, 44], overflows: false, nameBeforeBadge: true });
    await expect(row.locator('.project-working-word')).toBeHidden();
    expect(await announced(row)).toBe(true);
  });
});

test('Working rows carry their project’s icon and tint, with the selected outline over it', async ({
  page,
}) => {
  const working = page.locator('.desktop-ticket-sidebar').getByRole('grid', { name: 'Working' });
  const row = working.getByRole('row').filter({ hasText: 'Fix the conflicts' });
  const scripts = working.getByRole('row').filter({ hasText: 'Rotate the backup keys' });

  await expect(row.getByRole('img', { name: 'bookshop' })).toBeVisible();
  await expect(scripts.getByRole('img', { name: 'scripts' })).toBeVisible();

  const backgrounds = async () =>
    Promise.all(
      [row, scripts].map((item) =>
        item.evaluate((element) => getComputedStyle(element).backgroundColor),
      ),
    );

  const [blue, orange] = await backgrounds();

  expect(blue).not.toBe('rgba(0, 0, 0, 0)');
  expect(blue).not.toBe(orange);

  await row.click();
  await expect(row).toHaveClass(/selected/);
  await page.mouse.move(1200, 880);

  const [outline, selected] = await row.evaluate((element) => {
    const style = getComputedStyle(element);

    return [style.borderTopColor, style.backgroundColor];
  });

  expect(outline).not.toBe('rgba(0, 0, 0, 0)');
  expect(selected).not.toBe(blue);
});

test('a running open chat skips peeking under a folded project, uses a spinner badge, and drops its duplicate outline when open', async ({
  page,
}) => {
  const sidebar = page.locator('.desktop-ticket-sidebar');
  const working = sidebar.getByRole('grid', { name: 'Working' });
  const workingToggle = sidebar.getByRole('button', { name: /^Working/ });
  const group = sidebar.locator('.project-group[aria-label="bookshop"]');
  const row = banner(page, 'bookshop');
  const workingRow = working.getByRole('row').filter({ hasText: 'Fix the conflicts' });
  const projectRow = group.getByRole('row').filter({ hasText: 'Fix the conflicts' });

  await expect(row.locator('.project-working .spin')).toBeVisible();
  await expect(row.locator('.project-working .working-pet')).toHaveCount(0);

  await workingRow.click();
  await expect(workingRow).toHaveClass(/selected/);
  await expect(projectRow).toHaveCount(0);

  await workingToggle.click();
  await expect(projectRow).toBeVisible();

  await workingToggle.click();
  await expect(projectRow).toHaveCount(0);

  await row.locator('.project-name').click();
  await expect(projectRow).toBeVisible();
  await page.mouse.move(1200, 880);

  const borderOf = (target: Locator) =>
    target.evaluate((element) => getComputedStyle(element).borderTopColor);

  expect(await borderOf(workingRow)).not.toBe('rgba(0, 0, 0, 0)');
  expect(await borderOf(projectRow)).toBe('rgba(0, 0, 0, 0)');

  await projectRow.click();
  await page.mouse.move(1200, 880);
  expect(await borderOf(workingRow)).not.toBe('rgba(0, 0, 0, 0)');
  expect(await borderOf(projectRow)).toBe('rgba(0, 0, 0, 0)');
});
