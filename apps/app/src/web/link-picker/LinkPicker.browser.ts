import type { Page } from '@playwright/test';
import { expect, fakeBackend, sheetSettled, test } from '@visor/testing/browser.fixture';

// A todo's Link menu in a real browser: rows linked and unlinked in place with real keys, with Vim,
// and on a phone's sheet. What it lists for each offer is in LinkSearch.test.tsx.

const ENTRY = new URL('./LinkPicker.fixture.tsx', import.meta.url);
const TITLE = 'Link an event, ticket, project or web link';

// The board's tickets and no events, keeping every path asked so a test can say GitHub never was.
const fakeLinks = async (page: Page, more = 0) => {
  const asked: string[] = [];

  await fakeBackend(page, (request) => {
    const path = new URL(request.url).pathname;

    asked.push(path);

    if (path === '/api/jira/issues/board')
      return Response.json([
        {
          key: 'PROJ-5334',
          summary: 'Settings page update',
          status: 'To Do',
          statusCategory: 'new',
          type: 'Story',
          priority: 'Medium',
          updated: '2026-11-10T10:00:00.000Z',
        },
        ...Array.from({ length: more }, (_, index) => ({
          key: `PROJ-${6000 + index}`,
          summary: `Test chamber ${index + 1}`,
          status: 'To Do',
          statusCategory: 'new',
          type: 'Story',
          priority: 'Medium',
          updated: '2026-11-10T10:00:00.000Z',
        })),
      ]);

    if (path === '/api/calendar/sources') return Response.json({ events: [], home: [] });

    if (path === '/api/github/tickets/PROJ-5011/pulls')
      return Response.json([ticketPull(1335, 'PROJ-5011-api'), ticketPull(1336, 'PROJ-5011-web')]);

    if (path === '/api/github/pulls')
      return Response.json({ login: 'owner', authored: [], reviewing: [] });

    if (path.startsWith('/api/github')) return Response.json([]);

    return Response.json({ error: 'Not in this fixture.' }, { status: 404 });
  });

  return asked;
};

// A pull request whose branch names PROJ-5011.
const ticketPull = (number: number, branch: string) => ({
  repository: 'acme/bookshop',
  number,
  title: `Part ${number}`,
  url: `https://github.com/acme/bookshop/pull/${number}`,
  author: 'owner',
  draft: false,
  state: 'open',
  branch,
  base: 'main',
  additions: 1,
  deletions: 0,
  review: 'none',
  mergeable: 'mergeable',
  checks: 'none',
  labels: [],
  updatedAt: '2026-11-10T10:00:00.000Z',
});

const linked = (page: Page) => page.locator('output');

// Rows of any selection kind: a todo's one ticket and project are radios, the rest checkboxes.
const rows = (page: Page) => page.locator('.link-picker-menu [role^="menuitem"]');

// Each row's icon and title share a line, whatever the row's selection kind, rather than the icon
// stacking above the text.
const expectRowsOnOneLine = async (page: Page) => {
  const offsets = await rows(page).evaluateAll((items) =>
    items.map((row) => {
      const icon = row.firstElementChild?.getBoundingClientRect();
      const title = row.querySelector('.link-picker-title')?.getBoundingClientRect();

      return icon && title
        ? Math.abs(icon.top + icon.height / 2 - (title.top + title.height / 2))
        : Infinity;
    }),
  );

  expect(offsets.length).toBeGreaterThan(0);

  for (const offset of offsets) expect(offset).toBeLessThanOrEqual(3);
};

// Pictures for review, when the run names a folder for them.
const shoot = async (page: Page, name: string) => {
  const folder = process.env.LINK_MENU_SCREENSHOTS;

  if (folder)
    await page.screenshot({
      path: `${folder}/todos-link-menu-${name}.png`,
      animations: 'disabled',
    });
};

test('links and unlinks with the keyboard while it stays open, and asks GitHub nothing', async ({
  page,
  openFixture,
}) => {
  const asked = await fakeLinks(page);

  await openFixture(ENTRY);
  await page.getByRole('button', { name: TITLE }).focus();
  await page.keyboard.press('Enter');

  const search = page.getByRole('searchbox', {
    name: 'Search events, tickets, projects and web links',
  });

  await expect(search).toBeFocused();
  await expect(page.getByRole('menuitemradio', { name: /PROJ-5334/ })).toBeVisible();
  // The project already linked is checked; a todo holds one, so projects are radios.
  await expect(page.getByRole('menuitemradio', { name: /site/ })).toHaveAttribute(
    'aria-checked',
    'true',
  );
  await expectRowsOnOneLine(page);
  await shoot(page, 'open');

  await page.keyboard.type('vis');
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  // The new project replaces the old one, and the menu stays open for more.
  await expect(linked(page)).toContainText('"project":["/repos/visor"]');
  await expect(search).toBeFocused();

  await search.fill('');
  await page.keyboard.insertText('https://example.com/notes');

  const url = page.getByRole('menuitemcheckbox', { name: 'Link https://example.com/notes' });

  await expect(url).toBeVisible();
  await shoot(page, 'url');
  // What's typed highlights the first row, the link it names, and Enter links it, then unlinks it.
  await page.keyboard.press('Enter');
  await expect(linked(page)).toContainText('"url":["https://example.com/notes"]');
  await expect(url).toHaveAttribute('aria-checked', 'true');
  await page.keyboard.press('Enter');
  await expect(linked(page)).toContainText('"url":[]');
  await expect(url).toHaveAttribute('aria-checked', 'false');
  expect(asked.some((path) => path.startsWith('/api/github'))).toBe(false);
});

test('with Vim on, the search types the letters Vim moves by, links with keys and Esc closes it', async ({
  page,
  openFixture,
}) => {
  await fakeLinks(page);
  await openFixture(ENTRY, { search: '?vim' });
  await page.getByRole('button', { name: TITLE }).focus();
  await page.keyboard.press('Enter');

  const search = page.getByRole('searchbox', {
    name: 'Search events, tickets, projects and web links',
  });

  await expect(search).toBeFocused();
  await page.keyboard.type('jk');
  await expect(search).toHaveValue('jk');
  await search.fill('');
  await page.keyboard.type('visor');
  await expect(rows(page)).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(linked(page)).toContainText('"project":["/repos/visor"]');
  await expect(search).toBeFocused();
  await search.fill('');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: TITLE })).toBeFocused();
});

test('a pasted pull request takes Enter, with its plain web link after it', async ({
  page,
  openFixture,
}) => {
  const url = 'https://github.com/acme/bookshop/pull/1335';

  await fakeLinks(page);
  await openFixture(ENTRY, { search: '?pulls' });
  await page.getByRole('button', { name: 'Link a ticket, pull request or web link' }).click();
  await page.keyboard.insertText(url);

  await expect(rows(page).nth(1)).toHaveText(`Link ${url}`);
  await expect(rows(page).first()).toContainText('bookshop#1335');
  await page.keyboard.press('Enter');
  await expect(linked(page)).toContainText(`"pull":["${url}"]`);
});

test('a typed Jira key lists every pull request named after it, to tick them all', async ({
  page,
  openFixture,
}) => {
  await fakeLinks(page);
  await openFixture(ENTRY, { search: '?pulls' });
  await page.getByRole('button', { name: 'Link a ticket, pull request or web link' }).click();
  await page.keyboard.type('proj-5011');

  const pulls = page.getByRole('group', { name: 'Pull requests' }).getByRole('menuitemcheckbox');

  await expect(pulls).toHaveCount(2);
  await pulls.first().click();
  await pulls.last().click();
  await expect(linked(page)).toContainText(
    '"pull":["https://github.com/acme/bookshop/pull/1335","https://github.com/acme/bookshop/pull/1336"]',
  );
  await expect(pulls.first()).toHaveAttribute('aria-checked', 'true');
  await expectRowsOnOneLine(page);
  await shoot(page, 'pulls');
});

test.describe('on a tall window', () => {
  test.use({ viewport: { width: 1280, height: 1400 } });

  test('a long menu stops at the cap, the search staying put while the highlight scrolls the list', async ({
    page,
    openFixture,
  }) => {
    await fakeLinks(page, 20);
    await openFixture(ENTRY);
    await page.getByRole('button', { name: TITLE }).click();

    const popover = page.locator('.link-picker-popover');

    const search = page.getByRole('searchbox', {
      name: 'Search events, tickets, projects and web links',
    });

    await expect(page.getByRole('menuitemradio', { name: /PROJ-6006/ })).toBeVisible();
    expect((await popover.boundingBox())?.height).toBeLessThanOrEqual(400);

    const top = (await search.boundingBox())?.y;

    // Down to the last row it can pick, which starts below the cap.
    const last = page
      .locator('.link-picker-menu [role^="menuitem"]:not([aria-disabled="true"])')
      .last();

    for (let step = 0; step < 30 && (await last.getAttribute('data-focused')) === null; step++)
      await page.keyboard.press('ArrowDown');

    await expect(last).toHaveAttribute('data-focused');

    // The list scrolls the highlight into view a frame after it moves.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const menu = document.querySelector('.link-picker-menu')?.getBoundingClientRect();

          const row = document
            .querySelector('.link-picker-menu [data-focused]')
            ?.getBoundingClientRect();

          return Boolean(menu && row && row.top >= menu.top - 1 && row.bottom <= menu.bottom + 1);
        }),
      )
      .toBe(true);

    expect((await search.boundingBox())?.y).toBe(top);
    expect(
      await page.locator('.link-picker-menu').evaluate((menu) => menu.scrollTop),
    ).toBeGreaterThan(0);
  });
});

test.describe('on a phone', () => {
  test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 844 } });

  test('picks a project in a sheet, which stays open', async ({ page, openFixture }) => {
    await fakeLinks(page);
    await openFixture(ENTRY);
    await page.getByRole('button', { name: TITLE }).tap();
    await sheetSettled(page);
    await page.getByRole('menuitemradio', { name: 'visor' }).tap();
    await expect(linked(page)).toContainText('"project":["/repos/visor"]');
    await expect(page.getByRole('menuitemradio', { name: 'visor' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await expectRowsOnOneLine(page);
    await shoot(page, 'phone');
  });
});
