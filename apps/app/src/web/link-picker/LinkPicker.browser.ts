import type { Page } from '@playwright/test';
import { expect, fakeBackend, sheetSettled, test } from '@visor/testing/browser.fixture';

// A todo's Link menu in a real browser: its new kinds picked with real keys, with Vim, and on a
// phone's sheet. What it lists for each offer is in LinkSearch.test.tsx.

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

    return Response.json({ error: 'Not in this fixture.' }, { status: 404 });
  });

  return asked;
};

const chosen = (page: Page) => page.locator('output');

// Pictures for review, when the run names a folder for them.
const shoot = async (page: Page, name: string) => {
  const folder = process.env.LINK_MENU_SCREENSHOTS;

  if (folder)
    await page.screenshot({
      path: `${folder}/todos-link-menu-${name}.png`,
      animations: 'disabled',
    });
};

test('picks a project and a pasted web link with the keyboard, and asks GitHub nothing', async ({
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
  await expect(page.getByRole('menuitem', { name: /PROJ-5334/ })).toBeVisible();
  // The project already linked shows as linked, and isn't offered again.
  await expect(page.getByRole('menuitem', { name: /site/ })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await shoot(page, 'open');

  await page.keyboard.type('vis');
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(chosen(page)).toHaveText(
    JSON.stringify([{ kind: 'project', path: '/repos/visor', name: 'visor' }]),
  );

  await page.getByRole('button', { name: TITLE }).focus();
  await page.keyboard.press('Enter');
  await expect(search).toBeFocused();
  await page.keyboard.insertText('https://example.com/notes');
  await expect(
    page.getByRole('menuitem', { name: 'Link https://example.com/notes' }),
  ).toBeVisible();
  await shoot(page, 'url');
  // What's typed highlights the first row, the link it names.
  await page.keyboard.press('Enter');
  await expect(chosen(page)).toContainText('{"kind":"url","url":"https://example.com/notes"}');
  expect(asked.some((path) => path.startsWith('/api/github'))).toBe(false);
});

test('with Vim on, the search types the letters Vim moves by and picks with keys', async ({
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
  await expect(page.getByRole('menuitem')).toHaveCount(1);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(chosen(page)).toContainText('"kind":"project"');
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

  const rows = page.getByRole('menuitem');

  await expect(rows.nth(1)).toHaveText(`Link ${url}`);
  await expect(rows.first()).toContainText('bookshop#1335');
  await page.keyboard.press('Enter');
  await expect(chosen(page)).toHaveText(JSON.stringify([{ kind: 'pull', url, number: 1335 }]));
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

    await expect(page.getByRole('menuitem', { name: /PROJ-6006/ })).toBeVisible();
    expect((await popover.boundingBox())?.height).toBeLessThanOrEqual(400);

    const top = (await search.boundingBox())?.y;

    // Down to the last row it can pick, which starts below the cap.
    const last = page
      .locator('.link-picker-menu [role="menuitem"]:not([aria-disabled="true"])')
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

  test('picks a project in a sheet', async ({ page, openFixture }) => {
    await fakeLinks(page);
    await openFixture(ENTRY);
    await page.getByRole('button', { name: TITLE }).tap();
    await sheetSettled(page);
    await page.getByRole('menuitem', { name: 'visor' }).tap();
    await expect(chosen(page)).toContainText('"path":"/repos/visor"');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
});
