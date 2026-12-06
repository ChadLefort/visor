import type { Page } from '@playwright/test';

import type { sidebarRoutesBackend } from '~/web/shell/sidebar-routes-backend.fixture';
import { expect, navigate, test } from '~/web/shell/sidebar-routes-page.fixture';

const LIST = '.desktop-ticket-sidebar nav[aria-label="Projects"]';

const order = (page: Page) =>
  page
    .locator(`${LIST} > section`)
    .evaluateAll((groups) => groups.map((group) => group.getAttribute('aria-label')));

const group = (page: Page, name: string) => page.locator(`${LIST} > section[aria-label="${name}"]`);

const toggle = (page: Page, name: string) => group(page, name).locator('.project-toggle');

type ProjectBackend = ReturnType<typeof sidebarRoutesBackend>;

const openProjects = async (
  page: Page,
  open: (query: string) => Promise<ProjectBackend>,
  query: string,
) => {
  const backend = await open(query);

  await navigate(page, 'Projects', '/projects');

  return backend;
};

test('drags a project group onto another to take its place', async ({ page, openSidebar }) => {
  const backend = await openProjects(page, openSidebar, '?working');

  await expect.poll(() => order(page)).toEqual(['bookshop', 'scripts', 'project']);
  await group(page, 'scripts').locator('.project-row').dragTo(group(page, 'bookshop'));
  await expect.poll(() => order(page)).toEqual(['scripts', 'bookshop', 'project']);
  expect(backend.projectMoves).toEqual([
    { path: '/fixture/scripts', target: '/fixture/bookshop', place: 'before' },
  ]);
});

test('Alt+Up and Alt+Down move the focused group, and Enter and Vim keys still work', async ({
  page,
  openSidebar,
}) => {
  const backend = await openProjects(page, openSidebar, '?working&vim');

  await toggle(page, 'bookshop').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect.poll(() => order(page)).toEqual(['scripts', 'bookshop', 'project']);
  await expect(toggle(page, 'bookshop')).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect.poll(() => order(page)).toEqual(['bookshop', 'scripts', 'project']);
  await expect(toggle(page, 'bookshop')).toBeFocused();
  expect(backend.projectMoves.map(({ place }) => place)).toEqual(['after', 'before']);

  await page.keyboard.press('Enter');
  await expect(toggle(page, 'bookshop')).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('j');
  await expect(toggle(page, 'scripts')).toBeFocused();
  expect(backend.projectMoves).toHaveLength(2);
});

test('a refused move puts the group back and says so', async ({ page, openSidebar }) => {
  await openProjects(page, openSidebar, '?working&moveFails');

  await page.getByRole('button', { name: 'More actions for bookshop', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Move down' }).click();
  await expect(page.getByText("Couldn't move bookshop")).toBeVisible();
  await expect.poll(() => order(page)).toEqual(['bookshop', 'scripts', 'project']);
});

test('a pinned project stays ahead of the rest', async ({ page, openSidebar }) => {
  const backend = await openProjects(page, openSidebar, '?crowded');
  const pinned = 'pinned-quilting-pattern-library';
  const first = 'marmalade-orchard-inventory-reconciliation-service-with-a-very-long-name';

  const shown = [
    pinned,
    first,
    'kettle-and-teapot-catalogue',
    'lantern-archive-sweeper',
    'project',
  ];

  await expect.poll(() => order(page)).toEqual(shown);
  await toggle(page, first).focus();
  await page.keyboard.press('Alt+ArrowUp');
  await group(page, first).locator('.project-row').dragTo(group(page, pinned));
  expect(await order(page)).toEqual(shown);
  expect(backend.projectMoves).toEqual([]);
});
