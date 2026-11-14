import type { Page } from '@playwright/test';
import { expect, test } from '@visor/testing/browser.fixture';

const SIDEBAR = '.conversation-filter-trigger';
// Another instance: the same page from another origin, so with storage of its own, and a secure
// context as loopback is.
const PEER = 'http://peer.localhost';
const empty = { state: [], repository: [], shown: [], query: 'release' };

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./FilterMenu.fixture.tsx', import.meta.url));
  await expect(page.locator('output')).toBeAttached();
});

const state = async (page: Page) =>
  JSON.parse((await page.locator('output').textContent()) ?? 'null');

const loadedAs = (page: Page) => page.locator('output').getAttribute('data-load');

// Opens the page again, as a reload or at `url`, and waits for its fixture to have rendered anew.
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

const option = (page: Page, name: string) =>
  page.getByRole('menuitemcheckbox').filter({
    has: page.locator('[slot=label]').getByText(name, { exact: true }),
  });

const menuHasFocus = (page: Page) =>
  expect(
    page.locator(
      '.filter-popover:has([role=menu]):focus-within, .bottom-sheet:has([role=menu]):focus-within',
    ),
  ).toBeAttached();

const closeMenu = async (page: Page) => {
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
};

// Toggles a choice, then closes the menu, which a choice leaves open.
const choose = async (page: Page, trigger: string, name: string, mobile = false) => {
  await page.locator(trigger).click();

  if (mobile)
    await expect(
      page.locator('.bottom-sheet-overlay[data-expanded]:not([data-entering])'),
    ).toBeVisible();

  await menuHasFocus(page);
  await expect(page.getByRole('menuitemcheckbox')).not.toHaveCount(0);
  await expect(
    page.getByRole('menuitemcheckbox').filter({ hasText: /Clear|All repositories/ }),
  ).toHaveCount(0);
  await option(page, name).click();
  await closeMenu(page);
};

test('keeps filter choices instance-local across reloads, separate from search, with clear outside menus', async ({
  page,
  baseURL,
}) => {
  const own = page.url();
  const peer = `${PEER}${new URL(own).pathname}`;

  await page.route(`${PEER}/**`, async (route) => {
    const { pathname, search } = new URL(route.request().url());

    await route.fulfill({ response: await route.fetch({ url: `${baseURL}${pathname}${search}` }) });
  });

  await choose(page, SIDEBAR, 'Working');
  expect(await state(page)).toEqual({ ...empty, state: ['working'] });
  expect(
    await page
      .locator('.sidebar-search button:not([slot=clear])')
      .evaluateAll((buttons) =>
        buttons.every(
          (button) =>
            button.getBoundingClientRect().height === 40 &&
            button.getBoundingClientRect().width === 40,
        ),
      ),
  ).toBe(true);
  await choose(page, '[aria-label="Repository"]', 'owner/pi');
  await choose(page, '[aria-label^="Repository"]', 'owner/notes');
  await load(page);
  expect(await state(page)).toEqual({
    ...empty,
    state: ['working'],
    repository: ['owner/pi', 'owner/notes'],
  });
  await page.locator('.sidebar-search').getByRole('button', { name: 'Clear filters' }).click();

  const repositories = { ...empty, repository: ['owner/pi', 'owner/notes'] };

  await expect.poll(() => state(page)).toEqual(repositories);
  await load(page);
  expect(await state(page)).toEqual(repositories);
  await load(page, peer);
  expect(await state(page)).toEqual(empty);
  await choose(page, SIDEBAR, 'Needs attention');
  await load(page, own);
  expect(await state(page)).toEqual(repositories);
});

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
      (mobile ? 0 : parseFloat(getComputedStyle(title).paddingLeft));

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
    const left = document.querySelector('[role=menu]')?.getBoundingClientRect().left ?? NaN;

    return Array.from(document.querySelectorAll<HTMLElement>('[role=menuitemcheckbox]'), (item) => {
      const count = item.querySelector('.filter-chip-count');

      return {
        id: item.dataset.key,
        labelLeft: (item.querySelector('[slot=label]')?.getBoundingClientRect().left ?? NaN) - left,
        countRight: (count?.getBoundingClientRect().right ?? NaN) - left,
        count: count?.textContent,
      };
    });
  });

const filterGeometry = async (page: Page, width: number) => {
  const mobile = width <= 760;

  if (mobile)
    await expect(
      page.locator('.bottom-sheet-overlay[data-expanded]:not([data-entering])'),
    ).toBeVisible();

  await expect(page.locator('.bottom-sheet')).toHaveCount(mobile ? 1 : 0);
  await expect(page.locator('.filter-popover')).toHaveCount(mobile ? 0 : 1);
  expect(await rowGeometry(page, mobile)).toEqual(
    // The fixture's empty Waiting filter stays out of the sidebar's menu.
    Array.from({ length: 3 }, () => ({
      aligned: true,
      target: true,
      separated: true,
      fits: true,
    })),
  );

  return rowPlacement(page);
};

test('aligns mobile filter labels with sheet titles and keeps counts stable when selected, without changing desktop gutters', async ({
  page,
}) => {
  for (const [name, width] of [
    ['desktop', 1280],
    ['narrow', 390],
    ['small', 320],
  ] as const) {
    const mobile = width <= 760;
    const clear = page.locator('.sidebar-search').getByRole('button', { name: 'Clear filters' });

    await page.setViewportSize({ width, height: 850 });

    if (await clear.count()) {
      await clear.click();
      await expect.poll(() => state(page)).toEqual(empty);
    }

    await page.locator(SIDEBAR).click();
    await expect(page.getByRole('menu')).toBeVisible();

    const unselected = await filterGeometry(page, width);

    // Escape reaches a sheet once it has taken focus, a moment after it finishes entering.
    await menuHasFocus(page);
    await closeMenu(page);
    await choose(page, SIDEBAR, 'Working', mobile);
    await page.locator(SIDEBAR).click();
    await expect(
      page.locator('[role=menuitemcheckbox][aria-checked=true] .lucide-check'),
    ).toBeVisible();

    expect(await filterGeometry(page, width)).toEqual(unselected);
    await expect(page.locator('[aria-checked=true]')).toHaveCount(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
    await menuHasFocus(page);
    await page.locator('[role=menuitemcheckbox][aria-checked=true]').focus();
    await closeMenu(page);
    await page.screenshot({ path: test.info().outputPath(`${name}-controls.png`) });
  }
});

test('with Vim on, the filter field has normal mode, where pane keys leave and a second Esc clears it', async ({
  page,
}) => {
  await page.evaluate('window.vimMode(true)');

  const filter = page.getByRole('searchbox', { name: 'Filter crons' });

  await filter.click();
  await expect(filter).toHaveAttribute('data-vim', 'insert');
  // Esc goes to normal mode first, rather than clearing the search.
  await page.keyboard.press('Escape');
  await expect(filter).toHaveAttribute('data-vim', 'normal');
  await expect(filter).toHaveValue('release');
  await page.keyboard.type('$x');
  await expect(filter).toHaveValue('releas');
  await page.keyboard.press('Control+k');
  await expect(filter).not.toBeFocused();
  await expect(page.locator('section[aria-label="Sidebar controls"]:focus-within')).toBeAttached();

  await filter.click();
  await expect(filter).toHaveAttribute('data-vim', 'insert');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(filter).toHaveValue('');
});
