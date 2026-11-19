import type { Page } from '@playwright/test';
import { expect, type OpenFixture, test } from '@visor/testing/browser.fixture';

// Desktop behaviour is in PageSearch.test.tsx; this keeps phone widths, sheets, layout and styles.

const phone = 390;
// Beside its button, or in the bar a phone docks over the keyboard.
const FIELD = '.page-search input[type=search], .mobile-filter-bar input[type=search]';
const BAR = '.mobile-filter-bar';

const searchState = async (page: Page) =>
  JSON.parse((await page.locator('[data-route]').textContent()) ?? 'null');

const untilState = (page: Page, expected: Record<string, unknown>) =>
  expect.poll(() => searchState(page)).toEqual(expected);

const field = (page: Page) => page.locator(FIELD);

const focused = (page: Page) => expect(field(page)).toBeFocused();

const bodyText = (page: Page) => page.locator('body');

/**
 * Taps the middle of `selector` once nothing is moving: no animation running, its sheet risen
 * and holding focus in its menu, and it no longer inert, so the touch lands on it.
 */
const tap = async (page: Page, selector: string) => {
  const target = page.locator(selector);

  await expect
    .poll(() =>
      target.evaluate((element) => {
        if (
          element.closest('[inert]') ||
          document.getAnimations().some((animation) => animation.playState === 'running')
        )
          return false;

        const sheet = element.closest('.bottom-sheet');

        if (sheet && sheet.getBoundingClientRect().bottom > innerHeight + 1) return false;

        const menu = sheet?.querySelector('[role=menu]');

        return !menu || menu.contains(document.activeElement);
      }),
    )
    .toBe(true);
  await target.tap();
};

// A choice leaves the filter menu open, so Escape puts it away.
const closeMenu = async (page: Page) => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
};

const openSearch = async (
  page: Page,
  openFixture: OpenFixture,
  route: string,
  reducedMotion = false,
  extra = '',
) => {
  await page.emulateMedia({ reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  await openFixture(new URL('./PageSearch.fixture.tsx', import.meta.url), {
    search: `?route=${encodeURIComponent(route)}${extra}`,
  });
  await expect(page.locator('.page-search')).toBeAttached();
};

const triggerLeft = (page: Page) =>
  page
    .locator('.conversation-search-trigger')
    .evaluate((trigger) => trigger.getBoundingClientRect().left);

const noAnimations = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() =>
        document.getAnimations().every((animation) => animation.playState !== 'running'),
      ),
    )
    .toBe(true);

// The field opens to the left of its button and fits beside the page's actions.
const fitsBesideActions = (page: Page) =>
  page.evaluate((selector) => {
    const box = (found: Element | null) => {
      if (!found) throw new Error('A search part is missing.');

      return found.getBoundingClientRect();
    };

    const input = box(document.querySelector(selector));
    const trigger = box(document.querySelector('.conversation-search-trigger'));
    const actions = box(document.querySelector('.page-actions'));

    return (
      input.width > 100 &&
      input.right < trigger.left &&
      actions.left >= 0 &&
      actions.right <= innerWidth
    );
  }, FIELD);

const FILTERS = {
  jira: { type: 'Bug', people: ['owner', ''] },
  github: { repo: 'example/site', label: 'bug', show: 'ready' },
} as const;

const viewRoute = (view: keyof typeof FILTERS) =>
  `/${view}/?${new URLSearchParams(
    Object.entries(FILTERS[view]).map(([key, value]) => [
      key,
      typeof value === 'string' ? value : JSON.stringify(value),
    ]),
  )}`;

// Opens the field, beside its button or docked on a phone, and types `dialog`.
const expandAndType = async (page: Page, docked = false) => {
  await expect(field(page)).toHaveCount(0);

  const left = await triggerLeft(page);

  await tap(page, '.conversation-search-trigger');
  await focused(page);

  if (docked) await expect(page.locator(BAR)).toBeVisible();
  else
    await expect(page.locator('.conversation-search-input')).toHaveCSS(
      'transition-duration',
      /0\.18s/,
    );

  await page.keyboard.insertText('dialog');
  await expect.poll(async () => (await searchState(page)).q).toBe('dialog');

  return left;
};

const checkExpandedLeft = async (page: Page, left: number) => {
  await noAnimations(page);
  expect(await triggerLeft(page)).toBe(left);
  expect(await fitsBesideActions(page)).toBe(true);
};

// A phone's field docks across the foot of the screen, and its button stays where it was.
const checkDocked = async (page: Page, left: number) => {
  await noAnimations(page);
  expect(await triggerLeft(page)).toBe(left);

  const bar = await page.locator(BAR).evaluate((element) => {
    const box = element.getBoundingClientRect();

    return { left: box.left, width: box.width, top: box.top, screen: innerWidth };
  });

  expect(bar.left).toBe(0);
  expect(bar.width).toBe(bar.screen);
  expect(bar.top).toBeGreaterThan(600);
};

const clearSearchThenFilters = async (page: Page, filters: Record<string, unknown>) => {
  await tap(page, '[aria-label="Clear search"]');
  await focused(page);
  await untilState(page, filters);
  await page.keyboard.insertText('no matching item');
  await expect.poll(async () => (await searchState(page)).q).toBe('no matching item');
};

const clearFilters = async (page: Page) => {
  await tap(page, '[aria-label="Clear filters"]');
  await untilState(page, { q: 'no matching item' });
};

// Escape empties it; its button and Done each put the bar away, and ⌘F brings it back.
const closeAndReopen = async (page: Page) => {
  await field(page).focus();
  await page.keyboard.press('Escape');
  await untilState(page, {});
  await expect(bodyText(page)).toContainText('Repair dialog');
  await expect(bodyText(page)).toContainText('Repair keyboard');
  await focused(page);
  await tap(page, '[aria-label="Close search"]');
  await expect(field(page)).toHaveCount(0);
  await expect(page.locator('.conversation-search-trigger')).toBeFocused();
  await page.keyboard.press('ControlOrMeta+f');
  await focused(page);
  await tap(page, '.mobile-filter-done');
  await expect(field(page)).toHaveCount(0);
  await expect(page.locator('.conversation-search-trigger')).toBeFocused();
};

const STATUS_MENU = '[aria-label="Status"]';

// In Progress narrows the rows to one, and In Review widens them again with the menu still open.
const chooseStatuses = async (page: Page) => {
  const rows = page.locator('.page-rows .page-row');

  await tap(page, STATUS_MENU);
  await tap(page, '[role="menuitemcheckbox"][data-key="In Progress"]');
  await expect.poll(async () => (await searchState(page)).status).toBe('In Progress');
  await expect(rows).toHaveCount(1);
  await tap(page, '[role="menuitemcheckbox"][data-key="In Review"]');
  await expect
    .poll(async () => (await searchState(page)).status)
    .toEqual(['In Progress', 'In Review']);
  await expect(rows).toHaveCount(2);
  await closeMenu(page);
  await expect(page.locator('[aria-label^="Status"]')).toHaveAttribute(
    'aria-label',
    'Status: In Progress, In Review',
  );
};

const replaceQuery = async (page: Page, value: string) => {
  await field(page).selectText();

  if (value) await page.keyboard.insertText(value);
  else await page.keyboard.press('Backspace');
};

// Stands in for the browser's own history and links, without taking focus from the field.
const navigateSearch = (page: Page, action: 'back' | 'forward' | 'dialog' | 'keyboard') =>
  page.locator(`[data-navigation="${action}"]`).click();

const expectJiraQuery = async (page: Page, value: string, search?: string, status?: string) => {
  await untilState(page, {
    tab: 'search',
    q: 'board',
    ...(search ? { search } : {}),
    ...(status ? { status } : {}),
  });
  await expect(field(page)).toHaveValue(value);
  await expect(field(page)).toHaveAttribute('data-search-instance', 'original');
};

const markField = (page: Page) =>
  field(page).evaluate((input) => {
    if (input instanceof HTMLElement) input.dataset.searchInstance = 'original';
  });

test.describe('on a phone', () => {
  test.use({ viewport: { width: phone, height: 844 }, isMobile: true, hasTouch: true });

  for (const view of ['jira', 'github'] as const) {
    test(`${view} search docks over the keyboard, keeps filters and clears independently at ${phone}px`, async ({
      page,
      openFixture,
    }) => {
      const filters = FILTERS[view];

      await openSearch(page, openFixture, viewRoute(view));

      const left = await expandAndType(page, true);

      expect(await searchState(page)).toEqual({ ...filters, q: 'dialog' });
      await expect(bodyText(page)).toContainText('Repair dialog');
      await expect(bodyText(page)).not.toContainText('Repair keyboard');
      await checkDocked(page, left);
      await clearSearchThenFilters(page, filters);
      await expect(bodyText(page)).not.toContainText('Repair dialog');
      await expect(bodyText(page)).not.toContainText('Repair keyboard');
      await clearFilters(page);
      await closeAndReopen(page);
    });
  }

  test(`Jira search keeps the submitted query and status until Enter or clear at ${phone}px`, async ({
    page,
    openFixture,
  }) => {
    await openSearch(
      page,
      openFixture,
      '/jira/?tab=search&search=dialog&status=In%20Progress&q=board',
    );
    // Its search is on while the bar is away, and opening it shows what it is.
    await expect(page.locator('.page-search .sidebar-search')).toHaveAttribute('data-filtering');
    await tap(page, '.conversation-search-trigger');
    await focused(page);
    await expect(field(page)).toHaveValue('dialog');
    await field(page).selectText();
    await page.keyboard.insertText('  keyboard  ');
    await expect(field(page)).toHaveValue('  keyboard  ');
    expect(await searchState(page)).toEqual({
      tab: 'search',
      search: 'dialog',
      status: 'In Progress',
      q: 'board',
    });
    await page.keyboard.press('Enter');
    await untilState(page, { tab: 'search', search: 'keyboard', q: 'board' });
    // Each tab has its own search, whose bar opens again on its button.
    await tap(page, '.page-tabs a:first-of-type');
    await tap(page, '.conversation-search-trigger');
    await expect(field(page)).toHaveValue('board');
    await tap(page, '.page-tabs a:last-of-type');
    await tap(page, '.conversation-search-trigger');
    await expect(field(page)).toHaveValue('keyboard');
    await chooseStatuses(page);
    await expect(field(page)).toHaveValue('keyboard');
    await tap(page, '[aria-label="Clear search"]');
    await focused(page);
    await untilState(page, { tab: 'search', q: 'board' });
  });

  test(`Jira query navigation discards drafts without remounting or losing focus at ${phone}px`, async ({
    page,
    openFixture,
  }) => {
    await openSearch(page, openFixture, '/jira/?tab=search&q=board');
    await tap(page, '.conversation-search-trigger');
    await focused(page);
    await markField(page);
    await replaceQuery(page, 'dialog');
    await expectJiraQuery(page, 'dialog');
    await page.keyboard.press('Enter');
    await expectJiraQuery(page, 'dialog', 'dialog');
    await focused(page);
    await navigateSearch(page, 'dialog');
    await expectJiraQuery(page, 'dialog', 'dialog', 'In Progress');
    await focused(page);
    await replaceQuery(page, 'keyboard');
    await expectJiraQuery(page, 'keyboard', 'dialog', 'In Progress');
    await page.keyboard.press('Enter');
    await expectJiraQuery(page, 'keyboard', 'keyboard');
    await focused(page);
    await replaceQuery(page, 'discard this draft');
    await tap(page, STATUS_MENU);
    await tap(page, '[role="menuitemcheckbox"][data-key="In Review"]');
    await expectJiraQuery(page, 'discard this draft', 'keyboard', 'In Review');
    await closeMenu(page);
    await field(page).focus();
    await navigateSearch(page, 'back');
    await expectJiraQuery(page, 'dialog', 'dialog');
    await focused(page);
    await navigateSearch(page, 'forward');
    await expectJiraQuery(page, 'keyboard', 'keyboard', 'In Review');
    await focused(page);
    await replaceQuery(page, 'another discarded draft');
    await navigateSearch(page, 'dialog');
    await expectJiraQuery(page, 'dialog', 'dialog', 'In Progress');
    await focused(page);
    await navigateSearch(page, 'back');
    await expectJiraQuery(page, 'keyboard', 'keyboard', 'In Review');
    await focused(page);
    await navigateSearch(page, 'forward');
    await expectJiraQuery(page, 'dialog', 'dialog', 'In Progress');
    await focused(page);
  });

  test(`Jira query navigation handles empty and trimmed drafts at ${phone}px`, async ({
    page,
    openFixture,
  }) => {
    await openSearch(
      page,
      openFixture,
      '/jira/?tab=search&search=dialog&status=In%20Progress&q=board',
    );
    await tap(page, '.conversation-search-trigger');
    await focused(page);
    await markField(page);
    await replaceQuery(page, '  dialog  ');
    await page.keyboard.press('Enter');
    await expectJiraQuery(page, 'dialog', 'dialog');
    await focused(page);
    await replaceQuery(page, '');
    await expectJiraQuery(page, '', 'dialog');
    await navigateSearch(page, 'keyboard');
    await expectJiraQuery(page, 'keyboard', 'keyboard', 'In Review');
    await focused(page);
    await navigateSearch(page, 'back');
    await expectJiraQuery(page, 'dialog', 'dialog');
    await focused(page);
    await navigateSearch(page, 'forward');
    await expectJiraQuery(page, 'keyboard', 'keyboard', 'In Review');
    await focused(page);
    await replaceQuery(page, '   ');
    await expectJiraQuery(page, '   ', 'keyboard', 'In Review');
    await page.keyboard.press('Enter');
    await expectJiraQuery(page, '');
    await focused(page);
    await navigateSearch(page, 'back');
    await expectJiraQuery(page, 'dialog', 'dialog');
    await focused(page);
    await navigateSearch(page, 'forward');
    await expectJiraQuery(page, '');
    await focused(page);
    await replaceQuery(page, 'discarded');
    await tap(page, '[aria-label="Clear search"]');
    await expectJiraQuery(page, '');
    await focused(page);
    await page.keyboard.press('Enter');
    await expectJiraQuery(page, '');
    await focused(page);
  });

  test('restores GitHub Actions search with reduced motion and preserves run filters when clearing', async ({
    page,
    openFixture,
  }) => {
    await openSearch(
      page,
      openFixture,
      '/github/?tab=actions&q=dialog&repo=example/site&workflow=CI&show=passed',
      true,
    );
    await page.locator('.conversation-search-trigger').tap();
    await expect(field(page)).toHaveValue('dialog');
    await expect(page.locator(BAR)).toHaveCSS('animation-name', 'none');
    // Escape empties it as its clear button does.
    await field(page).press('Escape');
    await focused(page);
    await untilState(page, {
      tab: 'actions',
      repo: 'example/site',
      workflow: 'CI',
      show: 'passed',
    });
  });
});

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 844 }, hasTouch: true });

  // The desktop field opens to the left of its button and fits beside the page's actions, and its
  // clear buttons take a tap where they show.
  for (const view of ['jira', 'github'] as const) {
    test(`${view} search expands left and clears from where its buttons show at 1280px`, async ({
      page,
      openFixture,
    }) => {
      await openSearch(page, openFixture, viewRoute(view));

      const left = await expandAndType(page);

      await checkExpandedLeft(page, left);
      await clearSearchThenFilters(page, FILTERS[view]);
      await clearFilters(page);
    });
  }

  // The rest is in PageSearch.test.tsx; this taps the desktop status menu's items where they show.
  test('Jira status items take a tap where they show, and the menu stays open for more at 1280px', async ({
    page,
    openFixture,
  }) => {
    await openSearch(page, openFixture, '/jira/?tab=search&search=keyboard&q=board');
    await chooseStatuses(page);
  });
});

const stackRow = (page: Page) => page.locator('.pull-stack-timeline .page-row').first();

const openStack = async (page: Page) => {
  const toggle = page.locator('.pull-stack-toggle');

  await page.locator('.page-tabs a').filter({ hasText: 'All PRs' }).click();
  await expect.poll(async () => (await searchState(page)).tab).toBe('all');
  await expect(page.locator('.page-tabs [aria-current="page"]')).toHaveText('All PRs4');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.pull-stack-timeline')).toBeAttached();
};

const checkStackLines = async (page: Page) => {
  expect(
    await page
      .locator('.page-stack .pull-stack-timeline > li')
      .evaluateAll((rows) => rows.every((row) => getComputedStyle(row).borderTopWidth === '0px')),
  ).toBe(true);
  expect(
    await page
      .locator('.pull-stack-timeline > li')
      .first()
      .evaluate((row) => getComputedStyle(row, '::before').borderLeftWidth),
  ).toBe('1px');
  await expect(page.locator('.page-stack').first()).toHaveCSS('border-top-width', '1px');
  await expect(page.locator('.page-rows .diff-stat')).toHaveCount(0);
};

const checkRowHover = async (page: Page) => {
  await stackRow(page).evaluate((row) =>
    row.scrollIntoView({ block: 'center', behavior: 'instant' }),
  );
  await stackRow(page).hover();
  await expect(page.locator('.pull-stack-timeline .page-row:hover').first()).toBeAttached();
  expect(
    await stackRow(page).evaluate((element) => {
      const row = getComputedStyle(element);

      return (
        parseFloat(row.borderTopLeftRadius) > 0 &&
        parseFloat(row.borderBottomLeftRadius) > 0 &&
        row.borderTopRightRadius === '0px' &&
        row.borderBottomRightRadius === '0px'
      );
    }),
  ).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
};

for (const scheme of ['dark', 'light']) {
  for (const width of [390, 1280]) {
    test.describe(`at ${width}px`, () => {
      test.use({ viewport: { width, height: 844 }, isMobile: width < 760, hasTouch: true });

      test(`GitHub stacks keep a clear timeline and rounded row hovers in ${scheme} mode at ${width}px`, async ({
        page,
        openFixture,
      }) => {
        await openSearch(page, openFixture, '/github/', true, `&stack=1&theme=${scheme}`);
        await openStack(page);
        await checkStackLines(page);
        await checkRowHover(page);
      });
    });
  }
}
