import type { Locator, Page } from '@playwright/test';
import { planningEvent } from '@visor/shared/planning';
import { expect, fakeBackend, sheetSettled, test } from '@visor/testing/browser.fixture';

// Stays in a browser: hover and touch, where the picker opens, and real keys in its search.

const KEY = 'chat-12345678-1234-4234-8234-123456789abc';
const ENTRY = new URL('./ChatLinks.fixture.tsx', import.meta.url);

const issue = (key: string, summary: string, status: string, statusCategory: string) => ({
  key,
  summary,
  status,
  statusCategory,
  type: 'Story',
  priority: 'Medium',
  updated: '2026-11-10T10:00:00.000Z',
});

const pull = (number: number, title: string, extra: object = {}) => ({
  repository: 'acme/bookshop',
  number,
  title,
  url: `https://github.com/acme/bookshop/pull/${number}`,
  author: 'owner',
  draft: false,
  state: 'open',
  branch: `PROJ-${number}`,
  base: 'main',
  additions: 1,
  deletions: 1,
  review: 'approved',
  mergeable: 'mergeable',
  checks: 'passed',
  labels: [],
  updatedAt: '2026-11-10T10:00:00.000Z',
  ...extra,
});

const TICKETS = [
  issue('PROJ-5334', 'Settings page update', 'In Review', 'indeterminate'),
  issue('PROJ-5340', 'Filter settings by section', 'To Do', 'new'),
  issue('PROJ-5212', 'Settings card thumbnails', 'Done', 'done'),
];

const PULLS = [
  pull(1329, 'Settings update'),
  pull(1335, 'Lazy-load settings thumbnails', { draft: true }),
  pull(1301, 'Settings: fix the empty state', { state: 'merged' }),
];

const EVENT = {
  id: 'event-11111111-1111-4111-8111-111111111111',
  title: 'Release review',
  body: '',
  time: {
    kind: 'timed' as const,
    start: '2026-11-20T15:00:00.000Z',
    end: '2026-11-20T16:00:00.000Z',
    timeZone: 'UTC',
  },
  links: { conversationKeys: [KEY] },
  revision: 0,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
};

// The chat's links and event, the board, the owner's pull requests and the searches, keeping what's posted.
const fakeChat = async (page: Page) => {
  const posted: unknown[] = [];

  await fakeBackend(page, async (request) => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === `/api/tickets/${KEY}/links` && request.method === 'POST') {
      posted.push(await request.json());

      return Response.json({});
    }

    if (path === `/api/tickets/${KEY}/links`)
      return Response.json({
        ticketId: KEY,
        identity: null,
        jira: { state: 'available', url: 'https://jira.example/browse/PROJ-5334' },
        github: { state: 'unavailable', reason: 'Fixture' },
        repository: { state: 'unavailable', reason: 'Fixture' },
      });

    if (path === `/api/planning/${KEY}`)
      return Response.json({ todos: [], events: [planningEvent(EVENT)] });

    if (path === `/api/calendar/${EVENT.id}`) return Response.json(EVENT);

    if (path === '/api/jira/issues/PROJ-5334') return Response.json(TICKETS[0]);

    if (path === '/api/github/pulls/acme/bookshop/1329') return Response.json({ pull: PULLS[0] });

    if (path === '/api/jira/issues/board') return Response.json(TICKETS.slice(0, 2));

    if (path === '/api/github/pulls')
      return Response.json({ login: 'owner', authored: PULLS.slice(0, 2), reviewing: [] });

    if (path === '/api/jira/issues/search')
      return Response.json(TICKETS.filter(({ summary }) => /setting/i.test(summary)));

    if (path === '/api/github/pulls/search') return Response.json(PULLS);

    return Response.json({ error: 'Not in this fixture.' }, { status: 404 });
  });

  return posted;
};

const header = (page: Page) => page.getByRole('navigation', { name: 'Chat links' });

// The picker's rows, all checkboxes for a chat, which holds several of each kind.
const rows = (within: Locator) => within.locator('[role^="menuitem"]');

test('searches tickets and pull requests from + Link, grouped, with what is linked checked', async ({
  page,
  openFixture,
}) => {
  const posted = await fakeChat(page);

  await openFixture(ENTRY);

  const add = header(page).getByRole('button', {
    name: 'Link a todo, event, ticket or pull request',
  });

  await expect(header(page).getByRole('link', { name: /PROJ-5334/ })).toContainText('In Review');
  await add.click();

  const dialog = page.getByRole('dialog', { name: 'Link a todo, event, ticket or pull request' });

  await expect(dialog.getByRole('searchbox')).toBeFocused();

  // It opens under the button, its right edge on the button's.
  const [box, button] = await Promise.all([dialog.boundingBox(), add.boundingBox()]);

  expect(box && button && box.y >= button.y + button.height).toBe(true);
  expect(box && button && Math.abs(box.x + box.width - (button.x + button.width))).toBeLessThan(2);

  await page.keyboard.type('settings');
  await expect(rows(dialog)).toHaveCount(6);
  await expect(dialog.getByRole('group')).toHaveText([/^Tickets/, /^Pull requests/]);

  const linked = dialog.getByRole('menuitemcheckbox', { name: /PROJ-5334/ });

  await expect(linked).toHaveAttribute('aria-checked', 'true');
  await expect(linked).toContainText('Linked');

  await expect(dialog.getByRole('menuitemcheckbox', { name: /bookshop#1329/ })).toContainText(
    'Linked',
  );

  await expect(dialog.getByRole('menuitemcheckbox', { name: /bookshop#1335/ })).toContainText(
    'Draft',
  );

  // The first row takes the keys, linked or not; the next one down links, and the menu stays.
  await expect(dialog.getByRole('searchbox')).toHaveAttribute(
    'aria-activedescendant',
    (await linked.getAttribute('id')) ?? '',
  );
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => posted)
    .toEqual([{ linkedTickets: [{ key: 'PROJ-5340', summary: 'Filter settings by section' }] }]);
  await expect(dialog.getByRole('menuitemcheckbox', { name: /PROJ-5340/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expect(header(page).getByRole('link', { name: /PROJ-5340/ })).toBeVisible();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => posted)
    .toEqual([
      { linkedTickets: [{ key: 'PROJ-5340', summary: 'Filter settings by section' }] },
      { pullRequest: 'https://github.com/acme/bookshop/pull/1335' },
    ]);
  await expect(dialog).toBeVisible();
});

test("shows a chip's × on hover and keyboard focus, and offers Remove link in its menu", async ({
  page,
  openFixture,
}) => {
  const posted = await fakeChat(page);

  await openFixture(ENTRY);

  const ticket = header(page).getByRole('link', { name: /PROJ-5334/ });

  const removePull = header(page).getByRole('button', {
    name: 'Remove link to pull request bookshop#1329',
  });

  await expect(ticket).toBeVisible();
  await expect(removePull).toBeHidden();
  await header(page)
    .getByRole('link', { name: /bookshop#1329/ })
    .hover();
  await expect(removePull).toBeVisible();

  await ticket.focus();
  await expect(
    header(page).getByRole('button', { name: 'Remove link to Jira ticket PROJ-5334' }),
  ).toBeVisible();

  await ticket.click({ button: 'right' });

  const menu = page.getByRole('menu', { name: 'Actions' });

  await expect(menu.getByRole('menuitem')).toHaveText([
    'Open PROJ-5334',
    'Open in Jira',
    'Remove link',
  ]);
  await menu.getByRole('menuitem', { name: 'Remove link' }).click();
  await header(page)
    .getByRole('link', { name: /bookshop#1329/ })
    .hover();
  await removePull.click();
  await expect
    .poll(() => posted)
    .toEqual([
      { unlinkTicket: 'PROJ-5334' },
      { unlinkPullRequest: 'https://github.com/acme/bookshop/pull/1329' },
    ]);
});

test('with Vim on, l reaches + Link along the header, the picker links with keys and Esc closes it', async ({
  page,
  openFixture,
}) => {
  const posted = await fakeChat(page);

  await openFixture(ENTRY, { search: '?vim' });

  const add = header(page).getByRole('button', {
    name: 'Link a todo, event, ticket or pull request',
  });

  await header(page)
    .getByRole('link', { name: /PROJ-5334/ })
    .focus();

  for (
    let step = 0;
    step < 12 && !(await add.evaluate((button) => button === document.activeElement));
    step++
  )
    await page.keyboard.press('l');

  await expect(add).toBeFocused();
  await page.keyboard.press('Enter');

  const search = page.getByRole('searchbox', {
    name: 'Search todos, events, tickets and pull requests',
  });

  // Letters Vim moves by are typed into the search, as in other pickers' prompts.
  await expect(search).toBeFocused();
  await page.keyboard.type('jk');
  await expect(search).toHaveValue('jk');
  await search.fill('');
  await page.keyboard.type('settings');
  await expect(rows(page.locator('.link-picker-menu'))).toHaveCount(6);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect
    .poll(() => posted)
    .toEqual([{ linkedTickets: [{ key: 'PROJ-5340', summary: 'Filter settings by section' }] }]);
  await expect(search).toBeFocused();
  await search.fill('');
  await page.keyboard.press('Escape');
  await expect(add).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('keeps the × showing with touch-sized targets, and picks in a sheet', async ({
    page,
    openFixture,
  }) => {
    const posted = await fakeChat(page);

    await openFixture(ENTRY);

    const remove = header(page).getByRole('button', {
      name: 'Remove link to Jira ticket PROJ-5334',
    });

    const add = header(page).getByRole('button', {
      name: 'Link a todo, event, ticket or pull request',
    });

    const removeEvent = header(page).getByRole('button', {
      name: 'Remove link to event Release review',
    });

    await expect(remove).toBeVisible();
    await expect(removeEvent).toBeVisible();

    for (const target of [remove, removeEvent, add])
      expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await add.tap();
    await sheetSettled(page);
    await page.getByRole('menuitemcheckbox', { name: /bookshop#1335/ }).tap();
    await expect
      .poll(() => posted)
      .toEqual([{ pullRequest: 'https://github.com/acme/bookshop/pull/1335' }]);
  });
});
