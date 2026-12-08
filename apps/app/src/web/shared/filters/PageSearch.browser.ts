import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser/browser.fixture';
import type { OpenFixture } from '@visor/testing/browser/browser.fixture';

// oxlint-disable-next-line visor/comments -- happy-dom has no layout or touch
// What a search keeps and clears is in PageSearch.test.tsx; this keeps where it docks and expands,
// taps on its menus, and how a stack lines up.

const phone = 390;
const FIELD = '.page-search input[type=search], .mobile-filter-bar input[type=search]';
const BAR = '.mobile-filter-bar';

const searchState = async (page: Page) =>
  JSON.parse((await page.locator('[data-route]').textContent()) ?? 'null');

const untilState = (page: Page, expected: Record<string, unknown>) =>
  expect.poll(() => searchState(page)).toEqual(expected);

const field = (page: Page) => page.locator(FIELD);

const focused = (page: Page) => expect(field(page)).toBeFocused();

const bodyText = (page: Page) => page.locator('body');

const tap = async (page: Page, selector: string) => {
  const target = page.locator(selector);

  await expect
    .poll(() =>
      target.evaluate((element) => {
        if (
          element.closest('[inert]') ||
          document.getAnimations().some((animation) => animation.playState === 'running')
        ) {
          return false;
        }

        const sheet = element.closest('.bottom-sheet');

        if (sheet && sheet.getBoundingClientRect().bottom > innerHeight + 1) return false;

        const menu = sheet?.querySelector('[role=menu]');

        return !menu || menu.contains(document.activeElement);
      }),
    )
    .toBe(true);
  await target.tap();
};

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

const expandAndType = async (page: Page, docked = false) => {
  await expect(field(page)).toHaveCount(0);

  const left = await triggerLeft(page);

  await tap(page, '.conversation-search-trigger');
  await focused(page);

  if (docked) await expect(page.locator(BAR)).toBeVisible();
  else {
    await expect(page.locator('.conversation-search-input')).toHaveCSS(
      'transition-duration',
      /0\.18s/,
    );
  }

  await page.keyboard.insertText('dialog');
  await expect.poll(async () => (await searchState(page)).q).toBe('dialog');

  return left;
};

const checkExpandedLeft = async (page: Page, left: number) => {
  await noAnimations(page);
  expect(await triggerLeft(page)).toBe(left);
  expect(await fitsBesideActions(page)).toBe(true);
};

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
});

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 844 }, hasTouch: true });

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
        Number.parseFloat(row.borderTopLeftRadius) > 0 &&
        Number.parseFloat(row.borderBottomLeftRadius) > 0 &&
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
