import type { Page } from '@playwright/test';

import { expect, navigate, sidebarRoot, test } from '~/web/shell/sidebar-routes-page.fixture';

const list = (page: Page, name: string) =>
  sidebarRoot(page).locator(`[role="grid"][aria-label="${name}"]`);

const rows = (page: Page, name: string) =>
  list(page, name).locator('[role="row"] .ticket-summary').allTextContents();

const row = (page: Page, summary: string) =>
  sidebarRoot(page).locator('[role="row"]', { hasText: summary });

const openChats = async (page: Page) => navigate(page, 'Chats', '/chat');

test('drags a chat within Chats, and Alt+Up and Alt+Down move the focused one', async ({
  page,
  openSidebar,
}) => {
  const backend = await openSidebar('?ordered');

  await openChats(page);
  await expect
    .poll(() => rows(page, 'Chats'))
    .toEqual(['Plan the garden', 'Draft the newsletter', 'Sort the receipts', 'Book the dentist']);

  const start = await row(page, 'Book the dentist').boundingBox();

  if (!start) throw new Error('No row to drag');

  await page.mouse.move(start.x + 20, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y + start.height / 2, { steps: 4 });
  await page.mouse.up();
  await row(page, 'Book the dentist').dragTo(row(page, 'Draft the newsletter'));
  await expect
    .poll(() => rows(page, 'Chats'))
    .toEqual(['Plan the garden', 'Book the dentist', 'Draft the newsletter', 'Sort the receipts']);
  await expect(row(page, 'Book the dentist')).not.toHaveAttribute('aria-selected', 'true');
  await row(page, 'Book the dentist').click();
  await expect(page.locator('output')).toHaveText('/chat/chat-dentist');

  await row(page, 'Plan the garden').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect
    .poll(() => rows(page, 'Chats'))
    .toEqual(['Book the dentist', 'Plan the garden', 'Draft the newsletter', 'Sort the receipts']);
  await expect(row(page, 'Plan the garden')).toBeFocused();
  await page.keyboard.press('Alt+ArrowUp');
  await expect
    .poll(() => rows(page, 'Chats'))
    .toEqual(['Plan the garden', 'Book the dentist', 'Draft the newsletter', 'Sort the receipts']);
  await expect(row(page, 'Plan the garden')).toBeFocused();

  expect(backend.rowMoves).toEqual([
    { key: 'chat-dentist', target: 'chat-newsletter', place: 'before' },
    { key: 'chat-garden', target: 'chat-dentist', place: 'after' },
    { key: 'chat-garden', target: 'chat-dentist', place: 'before' },
  ]);
});

test('the row menu moves a ticket within its project and offers no move past either end', async ({
  page,
  openSidebar,
}) => {
  const backend = await openSidebar('?ordered');
  const project = list(page, 'bookshop chats and tickets');

  await expect
    .poll(() => rows(page, 'bookshop chats and tickets'))
    .toEqual(['Measure the shelves', 'Catalogue the returns']);

  await project
    .locator('[role="row"]', { hasText: 'Measure the shelves' })
    .click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Move down' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Move up' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await project
    .locator('[role="row"]', { hasText: 'Catalogue the returns' })
    .click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: 'Move down' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Move up' }).click();
  await expect
    .poll(() => rows(page, 'bookshop chats and tickets'))
    .toEqual(['Catalogue the returns', 'Measure the shelves']);
  expect(backend.rowMoves).toEqual([
    { key: 'local-catalogue', target: 'chat-shelves', place: 'before' },
  ]);
});

test('a row stays in its own section', async ({ page, openSidebar }) => {
  const backend = await openSidebar('?ordered');

  await expect.poll(() => rows(page, 'Unsorted')).toEqual(['Idle ticket']);
  await row(page, 'Measure the shelves').dragTo(row(page, 'Idle ticket'));
  await row(page, 'Idle ticket').dragTo(row(page, 'Catalogue the returns'));
  await row(page, 'Catalogue the returns').dragTo(row(page, 'Measure the shelves'));
  await expect
    .poll(() => rows(page, 'bookshop chats and tickets'))
    .toEqual(['Catalogue the returns', 'Measure the shelves']);
  expect(backend.rowMoves).toHaveLength(1);
  expect(await rows(page, 'Unsorted')).toEqual(['Idle ticket']);
});

test('a pinned chat stays in Pinned, a move steps over hidden rows, and a chat dropped on a pinned one is pinned there', async ({
  page,
  openSidebar,
}) => {
  const backend = await openSidebar('?ordered&pinnedReceipts');

  await openChats(page);
  await expect.poll(() => rows(page, 'Pinned')).toEqual(['Sort the receipts']);

  await row(page, 'Sort the receipts').dragTo(row(page, 'Book the dentist'));
  await row(page, 'Draft the newsletter').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect
    .poll(() => rows(page, 'Chats'))
    .toEqual(['Plan the garden', 'Book the dentist', 'Draft the newsletter']);

  await row(page, 'Plan the garden').dragTo(row(page, 'Sort the receipts'));
  await expect.poll(() => rows(page, 'Pinned')).toEqual(['Plan the garden', 'Sort the receipts']);
  await expect
    .poll(() => rows(page, 'Chats'))
    .toEqual(['Book the dentist', 'Draft the newsletter']);

  expect(backend.rowMoves).toEqual([
    { key: 'chat-newsletter', target: 'chat-dentist', place: 'after' },
  ]);
  expect(backend.pinPlaces).toEqual([
    {
      pin: { kind: 'item', key: 'chat-garden' },
      target: { kind: 'item', key: 'chat-receipts' },
      place: 'before',
    },
  ]);
});

test("a pinned project's menu moves it among the pins", async ({ page, openSidebar }) => {
  const backend = await openSidebar('?ordered&pinnedBookshop');

  await openChats(page);
  await sidebarRoot(page).getByRole('button', { name: 'More actions for bookshop' }).click();
  await expect(page.getByRole('menuitem', { name: 'Move down' })).toHaveCount(0);
  await page.getByRole('menuitem', { name: 'Move up' }).click();

  await expect
    .poll(() => backend.pinPlaces)
    .toEqual([
      {
        pin: { kind: 'project', path: '/fixture/bookshop' },
        target: { kind: 'item', key: 'chat-receipts' },
        place: 'before',
      },
    ]);
});

test('with nothing pinned, Pinned shows up to take a dragged chat', async ({
  page,
  openSidebar,
}) => {
  const backend = await openSidebar('?ordered');

  await openChats(page);
  await expect(list(page, 'Pinned')).toHaveCount(0);

  const heading = sidebarRoot(page).locator('.ticket-heading', { hasText: 'Pinned' });

  await row(page, 'Draft the newsletter').hover();
  await page.mouse.down();
  await page.mouse.move(10, 10, { steps: 4 });
  await heading.hover();
  await page.mouse.up();

  await expect.poll(() => rows(page, 'Pinned')).toEqual(['Draft the newsletter']);
  expect(backend.pinWrites).toEqual([
    { pin: { kind: 'item', key: 'chat-newsletter' }, pinned: true },
  ]);
});

test('a refused move puts the row back and says so', async ({ page, openSidebar }) => {
  await openSidebar('?ordered&moveFails');

  await openChats(page);
  await row(page, 'Plan the garden').focus();
  await page.keyboard.press('Alt+ArrowDown');
  await expect(page.getByText("Couldn't move Plan the garden")).toBeVisible();
  await expect
    .poll(() => rows(page, 'Chats'))
    .toEqual(['Plan the garden', 'Draft the newsletter', 'Sort the receipts', 'Book the dentist']);
});
