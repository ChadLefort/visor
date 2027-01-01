import type { Locator, Page } from '@playwright/test';
import { expect, keepScreen, sheetSettled, test } from '@visor/testing/browser/browser.fixture';

test.use({ viewport: { width: 390, height: 740 }, reducedMotion: 'reduce' });

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./FilterMenu.fixture.tsx', import.meta.url));
  await expect(page.locator('output')).toBeAttached();
});

const SHEET = '.bottom-sheet-overlay[data-expanded]:not([data-entering])';
const SIDEBAR = 'button[aria-label^="Filter conversations"]';
const CHIPS = 'button[aria-label^="Show crons"]';
const REPOSITORY = 'button[aria-label^="Repository"]';
// oxlint-disable-next-line visor/comments -- another instance is another origin, with storage of its own; a localhost name keeps it a secure context
const PEER = 'http://peer.localhost';
const empty = { state: [], repository: [], shown: [], query: 'release' };

const chosen = async (page: Page) =>
  JSON.parse((await page.locator('output').textContent()) ?? 'null');

const until = (page: Page, expected: Record<string, unknown>) =>
  expect.poll(() => chosen(page)).toEqual(expected);

const option = (page: Page, name: string) =>
  page.getByRole('menuitemcheckbox').filter({
    has: page.locator('[slot=label]').getByText(name, { exact: true }),
  });

const menuSettled = (page: Page) =>
  (page.viewportSize()?.width ?? 0) <= 760
    ? sheetSettled(page)
    : expect(page.locator('.filter-popover:focus-within')).toBeAttached();

const openMenu = async (page: Page, trigger: string) => {
  await page.locator(trigger).click();
  await expect(page.getByRole('menu')).toBeVisible();
  await menuSettled(page);
};

const closeMenu = async (page: Page, trigger: string) => {
  await menuSettled(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator(trigger)).toBeFocused();
};

const clear = async (page: Page, trigger: string, expected: Record<string, unknown> = empty) => {
  const item = page.getByRole('menuitem', { name: 'Clear filters' });

  await openMenu(page, trigger);
  await item.click();
  await until(page, expected);
  await expect(item).toHaveCount(0);
  await closeMenu(page, trigger);
};

const toggleSidebar = async (page: Page) => {
  await openMenu(page, SIDEBAR);
  await expect(page.locator('.filter-menu [role=group]')).toHaveCount(2);
  await option(page, 'Needs attention').click();
  await until(page, { ...empty, state: ['attention'] });
  await option(page, 'Discord').click();
  await until(page, { ...empty, state: ['attention', 'discord'] });
  await expect(page.locator('[role=menuitemcheckbox][aria-checked=true] [slot=label]')).toHaveText([
    'Needs attention',
    'Discord',
  ]);
  await option(page, 'Needs attention').click();
  await until(page, { ...empty, state: ['discord'] });

  await option(page, 'Working').focus();
  await page.keyboard.press(' ');
  await until(page, { ...empty, state: ['working', 'discord'] });
  await page.keyboard.press('Enter');
  await until(page, { ...empty, state: ['discord'] });
  await expect(page.getByRole('menu')).toBeVisible();
  await closeMenu(page, SIDEBAR);
};

const clearSidebar = async (page: Page) => {
  const trigger = page.locator(SIDEBAR);

  await expect(trigger).toHaveAttribute('aria-label', 'Filter conversations: Discord');
  await expect(trigger.locator('.corner-count')).toHaveText('1');
  await clear(page, SIDEBAR);
  await expect(page.locator('.corner-count')).toHaveCount(0);
};

const countPageFilters = async (page: Page) => {
  const trigger = page.locator(CHIPS);

  await openMenu(page, CHIPS);
  await option(page, 'Needs attention').click();
  await option(page, 'Working').click();
  await until(page, { ...empty, shown: ['attention', 'working'] });
  await expect(trigger.locator('.corner-count')).toHaveText('2');
  await option(page, 'Discord').click();
  await until(page, { ...empty, shown: ['attention', 'working', 'discord'] });
  await expect(trigger.locator('.corner-count')).toHaveText('3');
  await closeMenu(page, CHIPS);
  await expect(trigger).toHaveAttribute(
    'aria-label',
    'Show crons: Needs attention, Working, Discord',
  );
  await clear(page, CHIPS);
};

test('toggles several filters with the sheet left open, counts and clears them at 390px', async ({
  page,
}) => {
  await until(page, empty);
  await expect(page.locator('.bottom-sheet')).toHaveCount(0);
  await toggleSidebar(page);
  await clearSidebar(page);
  await countPageFilters(page);
});

const fitsTheScreen = (content: Locator) =>
  content.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    const title = document.querySelector('.bottom-sheet-heading h2')?.getBoundingClientRect();
    const rows = Array.from(element.querySelectorAll('[role=menuitemcheckbox]'));

    const box = (row: Element, selector: string) => {
      const found = row.querySelector(selector);

      if (!found) throw new Error(`A row has no ${selector}.`);

      return found.getBoundingClientRect();
    };

    return (
      !!title &&
      element.scrollHeight > element.clientHeight &&
      element.scrollWidth <= element.clientWidth &&
      bounds.left >= 0 &&
      bounds.right <= innerWidth &&
      bounds.bottom <= innerHeight + 1 &&
      !document.querySelector('.filter-popover') &&
      rows.every((row) => {
        const label = box(row, '[slot=label]');
        const count = box(row, '.filter-chip-count');
        const check = box(row, '.filter-option-check');

        return (
          Math.abs(label.left - title.left) < 1 &&
          label.right + 7 <= count.left &&
          (check.width === 0 || check.right + 7 <= count.left) &&
          count.right <= bounds.right
        );
      })
    );
  });

const openRepositories = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 740 });
  await page.locator(REPOSITORY).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator(SHEET)).toBeVisible();
  expect(await fitsTheScreen(page.locator('.bottom-sheet-content'))).toBe(true);
};

const chooseLastRepositories = async (page: Page) => {
  const active = page.locator('[role=menuitemcheckbox]:focus');

  await expect(page.locator('[role=menu]:focus-within')).toBeAttached();
  await page.getByRole('menuitemcheckbox').first().focus();
  await page.keyboard.press('End');
  await expect(active).toHaveAttribute('data-key', 'owner/project-36');
  await expect(active).toBeInViewport({ ratio: 1 });
  await expect(active.locator('.filter-chip-count')).toHaveText('36');
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press(' ');
  await until(page, { ...empty, repository: ['owner/project-35', 'owner/project-36'] });
  await page.keyboard.press('Escape');
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await expect(page.locator(REPOSITORY)).toBeFocused();
};

const checkSelectionAndClear = async (page: Page) => {
  await page.keyboard.press('Enter');
  await expect(page.locator(`${SHEET} [aria-checked=true] .lucide-check`)).toHaveCount(2);
  await sheetSettled(page);
  await page.keyboard.press('Escape');
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
  await clear(page, REPOSITORY);
  await expect(page.locator('.bottom-sheet-overlay')).toHaveCount(0);
};

test('opens long mobile filters as sheets with keyboard selection, counts and independent clearing', async ({
  page,
}) => {
  for (const width of [390, 320]) {
    await openRepositories(page, width);
    await chooseLastRepositories(page);
    await checkSelectionAndClear(page);
  }
});

const loadedAs = (page: Page) => page.locator('output').getAttribute('data-load');

const load = async (page: Page, url?: string) => {
  const previous = await loadedAs(page);

  await (url ? page.goto(url) : page.reload());
  await expect
    .poll(async () => {
      const current = await loadedAs(page);

      return typeof current === 'string' && current !== previous;
    })
    .toBe(true);
};

const choose = async (page: Page, trigger: string, name: string) => {
  await openMenu(page, trigger);
  await option(page, name).click();
  await closeMenu(page, trigger);
};

const rowGeometry = (page: Page, mobile: boolean) =>
  page.evaluate((mobile) => {
    const box = (row: Element, selector: string) => {
      const found = row.querySelector(selector);

      if (!found) throw new Error(`A row has no ${selector}.`);

      return found.getBoundingClientRect();
    };

    const title = document.querySelector('.bottom-sheet-heading h2, .filter-menu header');

    if (!title) throw new Error('The menu has no title.');

    const titleLeft =
      title.getBoundingClientRect().left +
      (mobile ? 0 : Number.parseFloat(getComputedStyle(title).paddingLeft));

    return Array.from(document.querySelectorAll('[role=menuitemcheckbox]'), (item) => {
      const label = box(item, '[slot=label]');
      const count = box(item, '.filter-chip-count');
      const check = box(item, '.filter-option-check');

      return {
        aligned: Math.abs(label.left - titleLeft) < 1,
        target: item.getBoundingClientRect().height >= (mobile ? 44 : 36),
        separated:
          (check.width === 0 || check.right + 7 <= count.left) && label.right + 7 <= count.left,
        fits: count.right <= innerWidth,
      };
    });
  }, mobile);

const rowPlacement = (page: Page) =>
  page.evaluate(() => {
    const left = document.querySelector('[role=menu]')?.getBoundingClientRect().left ?? Number.NaN;

    return Array.from(document.querySelectorAll<HTMLElement>('[role=menuitemcheckbox]'), (item) => {
      const count = item.querySelector('.filter-chip-count');

      return {
        id: item.dataset.key,
        labelLeft:
          (item.querySelector('[slot=label]')?.getBoundingClientRect().left ?? Number.NaN) - left,
        countRight: (count?.getBoundingClientRect().right ?? Number.NaN) - left,
        count: count?.textContent,
      };
    });
  });

const filterGeometry = async (page: Page, width: number) => {
  const mobile = width <= 760;

  if (mobile) {
    await expect(
      page.locator('.bottom-sheet-overlay[data-expanded]:not([data-entering])'),
    ).toBeVisible();
  }

  await expect(page.locator('.bottom-sheet')).toHaveCount(mobile ? 1 : 0);
  await expect(page.locator('.filter-popover')).toHaveCount(mobile ? 0 : 1);
  expect(await rowGeometry(page, mobile)).toEqual(
    Array.from({ length: 3 }, () => ({
      aligned: true,
      target: true,
      separated: true,
      fits: true,
    })),
  );

  return rowPlacement(page);
};

test.describe('on a desktop', () => {
  test.use({ viewport: { width: 1280, height: 850 } });

  test('keeps filter choices instance-local across reloads, separate from search, and clears one filter alone', async ({
    page,
    baseURL,
  }) => {
    const own = page.url();
    const peer = `${PEER}${new URL(own).pathname}`;

    await page.route(`${PEER}/**`, async (route) => {
      const { pathname, search } = new URL(route.request().url());

      await route.fulfill({
        response: await route.fetch({ url: `${baseURL}${pathname}${search}` }),
      });
    });

    await choose(page, SIDEBAR, 'Working');
    expect(await chosen(page)).toEqual({ ...empty, state: ['working'] });
    await choose(page, REPOSITORY, 'owner/pi');
    await choose(page, REPOSITORY, 'owner/notes');
    await load(page);
    expect(await chosen(page)).toEqual({
      ...empty,
      state: ['working'],
      repository: ['owner/pi', 'owner/notes'],
    });

    const repositories = { ...empty, repository: ['owner/pi', 'owner/notes'] };

    await clear(page, SIDEBAR, repositories);
    await load(page);
    expect(await chosen(page)).toEqual(repositories);
    await load(page, peer);
    expect(await chosen(page)).toEqual(empty);
    await choose(page, SIDEBAR, 'Needs attention');
    await load(page, own);
    expect(await chosen(page)).toEqual(repositories);
  });

  test('aligns mobile filter labels with sheet titles and keeps counts stable when selected, without changing desktop gutters', async ({
    page,
  }) => {
    for (const [name, width] of [
      ['filters-desktop', 1280],
      ['filters-narrow', 390],
      ['filters-small', 320],
    ] as const) {
      await page.setViewportSize({ width, height: 850 });

      await openMenu(page, SIDEBAR);

      const unselected = await filterGeometry(page, width);

      await closeMenu(page, SIDEBAR);
      await choose(page, SIDEBAR, 'Working');
      await openMenu(page, SIDEBAR);
      await expect(
        page.locator('[role=menuitemcheckbox][aria-checked=true] .lucide-check'),
      ).toBeVisible();

      expect(await filterGeometry(page, width)).toEqual(unselected);
      await expect(page.locator('[aria-checked=true]')).toHaveCount(1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
      await keepScreen(page, name);
      await closeMenu(page, SIDEBAR);
      await keepScreen(page, `${name}-controls`);
      await clear(page, SIDEBAR);
    }
  });

  test('with Vim on, the filter field has normal mode, where pane keys leave and a second Esc clears it', async ({
    page,
  }) => {
    await page.evaluate('window.vimMode(true)');

    const filter = page.getByRole('searchbox', { name: 'Filter crons' });

    await filter.click();
    await expect(filter).toHaveAttribute('data-vim', 'insert');
    await page.keyboard.press('Escape');
    await expect(filter).toHaveAttribute('data-vim', 'normal');
    await expect(filter).toHaveValue('release');
    await page.keyboard.type('$x');
    await expect(filter).toHaveValue('releas');
    await page.keyboard.press('Control+k');
    await expect(filter).not.toBeFocused();
    await expect(
      page.locator('section[aria-label="Sidebar controls"]:focus-within'),
    ).toBeAttached();

    await filter.click();
    await expect(filter).toHaveAttribute('data-vim', 'insert');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(filter).toHaveValue('');
  });
});
