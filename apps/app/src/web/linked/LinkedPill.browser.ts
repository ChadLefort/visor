import type { Locator, Page } from '@playwright/test';
import { planningEvent } from '@visor/shared/todos/planning';
import { expect, fakeBackend, sheetSettled, test } from '@visor/testing/browser/browser.fixture';

const KEY = 'chat-12345678-1234-4234-8234-123456789abc';
const ENTRY = new URL('./LinkedPill.fixture.tsx', import.meta.url);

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

const fakeChat = async (page: Page) => {
  const posted: unknown[] = [];

  await fakeBackend(page, async (request) => {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === `/api/tickets/${KEY}/links` && request.method === 'POST') {
      posted.push(await request.json());

      return Response.json({});
    }

    if (path === `/api/tickets/${KEY}/links`) {
      return Response.json({
        ticketId: KEY,
        identity: null,
        jira: { state: 'unavailable', reason: 'Fixture' },
        linkedJira: {
          'PROJ-5334': { state: 'available', url: 'https://jira.example/browse/PROJ-5334' },
        },
        github: { state: 'unavailable', reason: 'Fixture' },
        repository: { state: 'unavailable', reason: 'Fixture' },
      });
    }

    if (path === `/api/planning/${KEY}`) {
      return Response.json({ todos: [], events: [planningEvent(EVENT)] });
    }

    if (path === `/api/calendar/${EVENT.id}`) return Response.json(EVENT);

    if (path === '/api/jira/issues/PROJ-5334') return Response.json(TICKETS[0]);

    if (path === '/api/github/pulls/acme/bookshop/1329') return Response.json({ pull: PULLS[0] });

    if (path === '/api/jira/issues/suggestions') return Response.json(TICKETS.slice(0, 2));

    if (path === '/api/github/pulls') {
      return Response.json({ login: 'owner', authored: PULLS.slice(0, 2), reviewing: [] });
    }

    if (path === '/api/jira/issues/search') {
      return Response.json(TICKETS.filter(({ summary }) => /setting/i.test(summary)));
    }

    if (path === '/api/github/pulls/search') return Response.json(PULLS);

    return Response.json({ error: 'Not in this fixture.' }, { status: 404 });
  });

  return posted;
};

const LINK = 'Link a todo, event, ticket or pull request';

const pill = (page: Page) => page.getByRole('group', { name: 'Linked', exact: true });
const menuOf = (page: Page) => page.getByRole('dialog', { name: 'Linked', exact: true });

const openMenu = async (page: Page) => {
  await pill(page).getByRole('button', { name: 'Everything linked' }).click();
  await expect(menuOf(page)).toBeVisible();

  return menuOf(page);
};

const rows = (within: Locator) => within.locator('[role^="menuitem"]');

test('the menu leads to the picker, which searches and links with what is linked checked', async ({
  page,
  openFixture,
}) => {
  await fakeChat(page);
  await openFixture(ENTRY);
  await expect(pill(page).getByRole('link', { name: 'PROJ-5334, In Review' })).toBeVisible();

  const menu = await openMenu(page);

  await menu.getByRole('row', { name: 'Link something…' }).click();

  const dialog = page.getByRole('dialog', { name: LINK });

  await expect(menu).toHaveCount(0);
  await expect(dialog.getByRole('searchbox')).toBeFocused();

  const [box, anchor] = await Promise.all([dialog.boundingBox(), pill(page).boundingBox()]);

  expect(box && anchor && box.y >= anchor.y + anchor.height).toBe(true);

  await page.keyboard.type('settings');
  await expect(rows(dialog)).toHaveCount(6);
  await expect(dialog.getByRole('group')).toHaveText([/^Tickets/, /^Pull requests/]);

  const linked = dialog.getByRole('menuitemcheckbox', { name: /PROJ-5334/ });

  await expect(linked).toHaveAttribute('aria-checked', 'true');
  await expect(linked).toContainText('Linked');
  await expect(dialog.getByRole('menuitemcheckbox', { name: /bookshop#1335/ })).toContainText(
    'Draft',
  );
  await expect(dialog.getByRole('searchbox')).toHaveAttribute(
    'aria-activedescendant',
    (await linked.getAttribute('id')) ?? '',
  );
});

test("shows a row's × on hover and keyboard focus, and offers Remove link in the marks' menu", async ({
  page,
  openFixture,
}) => {
  const posted = await fakeChat(page);

  await openFixture(ENTRY);
  await pill(page)
    .getByRole('link', { name: /PROJ-5334/ })
    .click({ button: 'right' });

  const actions = page.getByRole('menu', { name: 'Actions' });

  await expect(actions.getByRole('menuitem')).toHaveText([
    'Open PROJ-5334',
    'Open in Jira',
    'Copy key',
    'Copy link',
    'Remove link',
  ]);
  await actions.getByRole('menuitem', { name: 'Remove link' }).click();
  await expect.poll(() => posted).toHaveLength(1);

  const menu = await openMenu(page);
  const row = menu.getByRole('row', { name: /bookshop#1329/ });
  const remove = menu.getByRole('button', { name: 'Remove link to pull request bookshop#1329' });

  await page.mouse.move(0, 0);
  await expect(remove).toHaveCSS('opacity', '0');
  await row.hover();
  await expect(remove).toHaveCSS('opacity', '1');
  await page.mouse.move(0, 0);
  await row.focus();
  await expect(remove).toHaveCSS('opacity', '1');
  await remove.click();
  await expect
    .poll(() => posted)
    .toContainEqual({ unlinkPullRequest: 'https://github.com/acme/bookshop/pull/1329' });
});

test('with Vim on, l walks the pill, and j, k, h and l walk its menu to every row and ×', async ({
  page,
  openFixture,
}) => {
  await fakeChat(page);
  await openFixture(ENTRY, { search: '?vim' });

  const everything = pill(page).getByRole('button', { name: 'Everything linked' });

  await everything.focus();
  await page.keyboard.press('l');
  await expect(pill(page).getByRole('link', { name: /PROJ-5334/ })).toBeFocused();
  await everything.focus();
  await page.keyboard.press('Enter');

  const menu = menuOf(page);

  const ticket = menu.getByRole('row', { name: /^PROJ-5334/ });
  const pull = menu.getByRole('row', { name: /^bookshop#1329/ });

  await expect(ticket).toBeFocused();
  await page.keyboard.press('j');
  await expect(pull).toBeFocused();
  await page.keyboard.press('l');
  await expect(pull.getByRole('button', { name: /^Remove link/ })).toBeFocused();
  await page.keyboard.press('h');
  await expect(pull).toBeFocused();
  await page.keyboard.press('k');
  await expect(ticket).toBeFocused();
  await page.keyboard.press('Shift+G');
  await expect(menu.getByRole('row', { name: 'Link something…' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(everything).toBeFocused();
});

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('opens the menu in a sheet with touch-sized rows and the × showing', async ({
    page,
    openFixture,
  }) => {
    const posted = await fakeChat(page);

    await openFixture(ENTRY);
    await pill(page)
      .getByRole('button', { name: /^\d+ linked$/ })
      .tap();
    await sheetSettled(page);

    const menu = menuOf(page);
    const remove = menu.getByRole('button', { name: 'Remove link to event Release review' });
    const more = menu.getByRole('row', { name: 'Link something…' });

    for (const target of [remove, more]) {
      expect((await target.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }

    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    ).toBe(true);

    await more.tap();
    await page.getByRole('menuitemcheckbox', { name: /bookshop#1335/ }).tap();
    await expect
      .poll(() => posted)
      .toEqual([{ pullRequests: ['https://github.com/acme/bookshop/pull/1335'] }]);
  });
});
