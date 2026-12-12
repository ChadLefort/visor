import type { Locator, Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

const SHARED_MATCHES = [
  'Shared Jira ticket',
  'Shared general chat',
  'Shared alpha chat',
  'Shared beta chat',
];

const SIDEBAR = new URL('../../shell/Sidebar.fixture.tsx', import.meta.url);

const route = (page: Page) => page.locator('output');

const searchInput = (page: Page) => page.locator('input[type=search]');

const filterTrigger = (page: Page) => page.locator('.conversation-filter-trigger');

const searchTrigger = (page: Page) => page.locator('.conversation-search-trigger');

const results = (page: Page) =>
  page.locator('[aria-label="Matching conversations across all projects"] .ticket-summary');

const clickText = (page: Page, text: string) =>
  page.locator('button, [role="row"]').filter({ hasText: text }).first().click();

const menuOpen = (page: Page) =>
  expect(page.locator('*:has(> [role="menu"]):focus-within')).toBeAttached();

const checkbox = (page: Page, text: string) =>
  page.locator('[role="menuitemcheckbox"]').filter({ hasText: new RegExp(`^${text}`) });

const chooseFilter = async (page: Page, ...texts: string[]) => {
  await filterTrigger(page).click();
  await menuOpen(page);

  for (const text of texts) await checkbox(page, text).click();

  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
};

const openSearch = async (page: Page) => {
  await searchTrigger(page).click();
  await expect(searchInput(page)).toBeFocused();
};

const open = async (page: Page, openFixture: OpenFixture, styles = false) => {
  await openFixture(new URL('./GlobalChatSearch.fixture.tsx', import.meta.url), { styles });
  await expect(searchTrigger(page)).toBeAttached();
};

test.describe('across the app', () => {
  test.use({ viewport: { width: 1200, height: 900 } });

  test("gives the Work and Chat views their own search and filters, and other views Work's", async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await expect(route(page)).toHaveText('/code');
    await clickText(page, 'Work view');
    await openSearch(page);
    await page.keyboard.insertText('shared');

    await expect(results(page)).toHaveText(['Shared Jira ticket', 'Shared alpha chat']);
    await chooseFilter(page, 'Alpha');
    await expect(results(page)).toHaveText(['Shared alpha chat']);
    await chooseFilter(page, 'Unsorted');
    await expect(results(page)).toHaveText(['Shared Jira ticket', 'Shared alpha chat']);
    await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Filter work: Alpha, Unsorted');

    await clickText(page, 'Chat view');
    await expect(route(page)).toHaveText('/chat');
    await expect(page.locator('.global-chat-results')).toHaveCount(0);
    await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Filter chats');
    await openSearch(page);
    await page.keyboard.insertText('shared');
    await expect(results(page)).toHaveText(['Shared general chat', 'Shared beta chat']);
    await chooseFilter(page, 'Crons');
    await expect(results(page)).toHaveText(['Shared beta chat']);
    await expect(page.locator('.global-chat-results-heading span').first()).toHaveText(
      '1 conversation',
    );

    await clickText(page, 'Usage');
    await expect(route(page)).toHaveText('/usage');
    await expect(results(page)).toHaveText(['Shared Jira ticket', 'Shared alpha chat']);
    await expect(searchInput(page)).toHaveValue('shared');
  });

  test('leaves out choices with nothing to show and keeps counts as choices change', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await clickText(page, 'Chat view');
    await filterTrigger(page).click();
    await menuOpen(page);

    const choices = page.locator('[role="menuitemcheckbox"]');

    await expect(choices).toHaveText([/^You\s*1/, /^Crons\s*1/]);
    await checkbox(page, 'Crons').click();
    await expect(checkbox(page, 'Crons')).toHaveAttribute('aria-checked', 'true');
    await expect(choices).toHaveText([/^You\s*1/, /^Crons\s*1/]);
  });

  test('clears filters independently of search and remembers the filter, not the query, on reload', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await openSearch(page);
    await page.keyboard.insertText('shared');
    await expect(results(page)).toHaveText(SHARED_MATCHES);
    await chooseFilter(page, 'Jira');
    await expect(results(page)).toHaveText(['Shared Jira ticket']);
    await clickText(page, 'Usage');
    await expect(route(page)).toHaveText('/usage');
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(results(page)).toHaveText(SHARED_MATCHES);
    await expect(searchInput(page)).toHaveValue('shared');
    await expect(page.locator('[aria-label="Clear filters"]')).toHaveCount(0);
    await chooseFilter(page, 'Jira');
    await expect(results(page)).toHaveText(['Shared Jira ticket']);
    await page.reload();
    await expect(searchTrigger(page)).toBeAttached();
    await expect(results(page)).toHaveText(['Shared Jira ticket']);
    await expect(searchInput(page)).toHaveCount(0);
  });

  test('shows the active filters and restores focus when their menu is dismissed', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await chooseFilter(page, 'Working');
    await expect(results(page)).toHaveText(['Shared alpha chat']);
    await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Filter work: Working');
    await filterTrigger(page).click();
    await expect(page.getByRole('menu')).toBeAttached();

    const checked = page.locator('[role="menuitemcheckbox"][aria-checked="true"]');

    await expect(checked).toHaveCount(1);
    await checked.focus();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(filterTrigger(page)).toBeFocused();
    await page.getByRole('button', { name: 'Clear filters' }).click();
    await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Filter work');
    await expect(page.locator('.global-chat-results')).toHaveCount(0);
  });

  test('opens subtle search from the keyboard and keeps a nonempty query visible after focus leaves', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, true);
    await expect(searchInput(page)).toHaveCount(0);

    const top = async (selector: string) => (await page.locator(selector).boundingBox())?.y;

    const height = async (selector: string) => (await page.locator(selector).boundingBox())?.height;

    const [listTop, closedHeight] = await Promise.all([
      top('aside > p'),
      height('.sidebar-search'),
    ]);

    expect(closedHeight).toBe(40);
    expect(
      await page.evaluate(() => {
        const filter = document.querySelector('.conversation-filter-trigger');
        const search = document.querySelector('.conversation-search-trigger');

        return (
          (filter?.getBoundingClientRect().left ?? 0) - (search?.getBoundingClientRect().right ?? 0)
        );
      }),
    ).toBe(4);
    await searchTrigger(page).focus();
    await page.keyboard.press('Enter');
    await expect(searchInput(page)).toBeFocused();
    expect(await height('.sidebar-search')).toBe(closedHeight);
    expect(await top('aside > p')).toBe(listTop);
    expect(await height('.search-field')).toBe(40);
    await page.keyboard.insertText('shared');
    await expect(results(page)).toHaveText(SHARED_MATCHES);
    await page.locator('nav button').first().focus();
    await expect(searchInput(page)).toHaveValue('shared');
    await expect(searchTrigger(page)).toHaveAttribute('aria-expanded', 'true');
  });

  test('the search only animates open when motion is welcome', async ({ page, openFixture }) => {
    await open(page, openFixture, true);
    await openSearch(page);

    const input = page.locator('.conversation-search-input');

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(input).not.toHaveCSS('transition-duration', '0s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(input).toHaveCSS('transition-duration', '0s');
  });

  test('closes an empty search on leaving or explicitly, restoring focus without hiding filters', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);
    await openSearch(page);
    await page.locator('nav button').first().focus();
    await expect(searchInput(page)).toHaveCount(0);
    await openSearch(page);
    await searchTrigger(page).click();
    await expect(searchInput(page)).toHaveCount(0);
    await expect(searchTrigger(page)).toBeFocused();
    await chooseFilter(page, 'Working');
    await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Filter work: Working');
    await expect(searchInput(page)).toHaveCount(0);
  });

  test('opens matching chats and tickets through their own result rows', async ({
    page,
    openFixture,
  }) => {
    const selected = () => page.evaluate(() => document.body.dataset.selected);

    await open(page, openFixture);
    await chooseFilter(page, 'Working');
    await expect(results(page)).toHaveText(['Shared alpha chat']);
    await clickText(page, 'Shared alpha chat');
    await expect.poll(selected).toBe('chat-a');
    await chooseFilter(page, 'Working', 'Jira');
    await expect(results(page)).toHaveText(['Shared Jira ticket']);
    await clickText(page, 'Shared Jira ticket');
    await expect.poll(selected).toBe('PROJ-99');
  });
});

const jiraRows = (page: Page) => page.locator('[aria-label="My Jira tickets"] .mono');

test('switches to Jira-only search and status filters without broadening queries or losing global search', async ({
  page,
  openFixture,
}) => {
  const requests: string[] = [];

  await fakeBackend(page, (request) => {
    requests.push(request.url);

    return undefined;
  });
  await openFixture(SIDEBAR);
  await searchTrigger(page).click();
  await expect(searchInput(page)).toBeFocused();
  await page.keyboard.insertText('Idle ticket');
  await expect(page.locator('.global-chat-results')).toBeAttached();
  await page.locator('[aria-label="Jira"]').click();
  await expect(jiraRows(page)).toHaveText(['PROJ-2', 'PROJ-1']);
  await filterTrigger(page).click();
  await menuOpen(page);
  await checkbox(page, 'In Review').click();
  await expect(jiraRows(page)).toHaveText(['PROJ-1']);
  await checkbox(page, 'In Progress').click();
  await expect(jiraRows(page)).toHaveText(['PROJ-2', 'PROJ-1']);
  await expect(filterTrigger(page)).toHaveAttribute(
    'aria-label',
    'Filter my Jira tickets: In Progress, In Review',
  );
  await checkbox(page, 'In Progress').click();
  await expect(jiraRows(page)).toHaveText(['PROJ-1']);
  await page.keyboard.press('Escape');
  await expect(filterTrigger(page)).toBeFocused();
  await expect(filterTrigger(page)).toHaveAttribute(
    'aria-label',
    'Filter my Jira tickets: In Review',
  );
  await searchTrigger(page).click();
  await expect(searchInput(page)).toBeFocused();
  await page.keyboard.insertText('proj-2');
  await expect(jiraRows(page)).toHaveText(['PROJ-2']);
  await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Filter my Jira tickets');
  await page.locator('[aria-label="Work"]').click();
  await expect(page.locator('.global-chat-results')).toBeAttached();
  await expect(searchInput(page)).toHaveValue('Idle ticket');
  await page.locator('[aria-label="Jira"]').click();
  await expect(jiraRows(page)).toHaveText(['PROJ-2']);
  await expect(searchInput(page)).toHaveValue('proj-2');
  expect(requests.filter((url) => url.includes('/api/jira/'))).toEqual([]);
});

const cardLayout = (row: Locator) =>
  row.evaluate((element) => {
    const stage = element.querySelector('.ticket-item-stage');
    const top = element.querySelector('.ticket-item-top');
    const summary = element.querySelector('.ticket-summary');

    if (!stage || !top || !summary) throw new Error('A card is missing a part.');

    return {
      display: getComputedStyle(element).display,
      stageDisplay: getComputedStyle(stage).display,
      stage: stage.textContent?.trim(),
      branch: !!stage.querySelector('.lucide-git-branch'),
      topBeforeSummary: top.getBoundingClientRect().top < summary.getBoundingClientRect().top,
      whiteSpace: getComputedStyle(summary).whiteSpace,
      direction: getComputedStyle(top).flexDirection,
    };
  });

test('preserves comfortable card hierarchy and compact single-line density, including priority rows', async ({
  page,
  openFixture,
}) => {
  await openFixture(SIDEBAR);
  await expect(page.locator('.ticket-item-stage').first()).toBeAttached();

  const idle = page.locator('.ticket-item').filter({ hasText: 'Idle ticket fixture' }).first();
  const working = page.locator('.priority-list .ticket-item').first();
  const comfortableHeight = (await idle.boundingBox())?.height ?? 0;

  expect(await cardLayout(idle)).toMatchObject({
    display: 'grid',
    stageDisplay: 'flex',
    stage: 'Research',
    branch: true,
    topBeforeSummary: true,
  });
  await expect(working).toHaveCSS('display', 'grid');
  await openFixture(SIDEBAR, { search: '?density=compact' });
  await expect(page.locator('.sidebar[data-cards=compact]')).toBeAttached();
  expect(await cardLayout(idle)).toMatchObject({
    display: 'flex',
    stageDisplay: 'none',
    whiteSpace: 'nowrap',
    direction: 'row-reverse',
  });
  await expect(working).toHaveCSS('display', 'flex');
  expect((await idle.boundingBox())?.height).toBeLessThan(comfortableHeight);
});

test('opens assigned Jira details without starting work, leaving Start as a separate explicit action', async ({
  page,
  openFixture,
}) => {
  let starts = 0;

  await fakeBackend(page, (request) => {
    if (request.method !== 'POST' || !request.url.endsWith('/start')) return undefined;

    starts++;

    return Response.json({});
  });
  await openFixture(SIDEBAR, { styles: false });
  await page.locator('.jira-candidate-link').first().click();
  await expect(page.locator('#jira-detail')).toBeAttached();
  expect(starts).toBe(0);
  await page.locator('[aria-label="Work"]').click();
  await expect(page.locator('.jira-candidate-link').first()).toBeAttached();
  expect(
    await page
      .locator('.jira-candidate-link')
      .first()
      .evaluate((link) => link.contains(document.querySelector('.ticket-start'))),
  ).toBe(false);
  await page.locator('.ticket-start').first().click();
  await expect.poll(() => starts).toBe(1);
});
