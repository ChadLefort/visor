import { join } from 'node:path';

import type { Page } from '@playwright/test';
import {
  expect,
  fakeBackend,
  openAsKeyboardCloses,
  sheetAtRest,
  test,
} from '@visor/testing/browser/browser.fixture';

const TRIGGER = '[aria-label^="Model (applies"]';
const INPUT = 'input[aria-label="Search models"]';

const FAVORITE = {
  path: '/api/model-favorites',
  body: { provider: 'alpha', modelId: 'model-178', favorite: true },
};

const holds = (page: Page, expression: string) =>
  expect.poll(() => page.evaluate(`Boolean(${expression})`)).toBe(true);

const selected = (page: Page) => page.locator('output[aria-label="Selected model"]');

const status = (page: Page, count: string) =>
  expect(page.locator('[role="status"]')).toHaveText(new RegExp(`^${count}`));

const grid = (page: Page) => page.getByRole('grid');

const firstRow = (page: Page) => page.locator('.model-row').first();

const sheetOpen = (page: Page) =>
  expect(page.locator('.bottom-sheet-overlay[data-expanded]:not([data-entering])')).toBeAttached();

const focusTrigger = (page: Page) => expect(page.locator(TRIGGER)).toBeFocused();

const open = async (page: Page) => {
  await page.locator(TRIGGER).focus();
  await page.keyboard.press('Enter');
  await expect(grid(page)).toBeAttached();
  await holds(
    page,
    `!document.querySelector('.bottom-sheet-overlay') || (!!document.querySelector('.bottom-sheet-overlay[data-expanded]:not([data-entering])') && !document.querySelector('.bottom-sheet-content [inert]'))`,
  );
};

const search = async (page: Page, value: string) => {
  await page.locator(INPUT).focus();
  await page.keyboard.insertText(value);
  await status(page, '1 of 180');
};

const closedWith = async (page: Page, key: string) => {
  await page.keyboard.press(key);
  await expect(grid(page)).toHaveCount(0);
};

const screenshot = async (page: Page, name: string) => {
  const directory = process.env.MODEL_PICKER_SCREENSHOT_DIR;

  if (!directory) return;

  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.screenshot({ path: join(directory, `${name}.png`) });
};

const checkPresentation = async (page: Page, width: number) => {
  await expect(page.locator('.bottom-sheet')).toHaveCount(width <= 760 ? 1 : 0);
  await expect(page.locator('.model-picker-popover')).toHaveCount(width > 760 ? 1 : 0);
  await expect(page.getByRole('dialog')).toHaveCount(1);
  await holds(
    page,
    `document.querySelectorAll('[role="row"]').length > 0 && document.querySelectorAll('[role="row"]').length < 180`,
  );

  if (width <= 760) {
    await expect(page.locator('input:focus')).toHaveCount(0);
    await holds(
      page,
      `document.querySelector('.bottom-sheet').getBoundingClientRect().bottom <= innerHeight + 1`,
    );
    await holds(
      page,
      `(() => { const c=document.querySelector('.bottom-sheet-content'); return c.scrollWidth <= c.clientWidth; })()`,
    );
  } else {
    await expect(page.locator(INPUT)).toBeFocused();
  }
};

const chooseProvider = (page: Page, provider: string) =>
  page
    .locator('.model-provider-chip')
    .filter({ hasText: new RegExp(`^${provider}$`) })
    .click();

const checkProviderChips = async (page: Page, width: number) => {
  await chooseProvider(page, 'provider-with-an-extraordinarily-long-name');
  await status(page, '15 of 180');
  expect(
    await page.evaluate(
      `document.querySelector('.model-provider-chips').getBoundingClientRect().right <= innerWidth`,
    ),
  ).toBe(true);
  await screenshot(page, `model-${width}-provider`);
  await chooseProvider(page, 'All');
  await status(page, '180 of 180');
};

const checkGeometry = async (page: Page) => {
  await holds(page, `document.querySelector('.model-row')?.getBoundingClientRect().height >= 40`);
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  expect(
    await page.evaluate(`(() => {
    const sheet = document.querySelector('.bottom-sheet');
    const heading = document.querySelector('.bottom-sheet-heading h2, .model-picker-heading h2').getBoundingClientRect();
    const search = document.querySelector('.model-search').getBoundingClientRect();
    const favorites = document.querySelector('.model-filter-favorites').getBoundingClientRect();
    const rows = [...document.querySelectorAll('.model-row')].sort((first, second) => first.getBoundingClientRect().top - second.getBoundingClientRect().top);
    return {
      aligned: rows.every(row => Math.abs(row.querySelector('.model-row-text').getBoundingClientRect().left - heading.left) < 2),
      toolbar: Math.abs(search.top - favorites.top) < 2 && search.right <= favorites.left,
      favoriteIcon: favorites.width === 44 && document.querySelector('.model-filter-favorites').textContent === '' && document.querySelector('.model-filter-favorites').getAttribute('aria-label') === 'Favorites',
      namesClamped: rows.every(row => {
        const name = row.querySelector('.model-row-name');
        const style = getComputedStyle(name);
        return name.getBoundingClientRect().height === 24 && style.whiteSpace === 'nowrap' && style.textOverflow === 'ellipsis' && style.overflow === 'hidden';
      }),
      fullIdentity: rows.every(row => {
        const name = row.querySelector('.model-row-name');
        const identifier = row.querySelector('.model-row-id');
        return row.getAttribute('aria-label') === name.textContent && identifier.querySelector('.sr-only').textContent.startsWith(name.title);
      }),
      touchTargets: [...document.querySelectorAll(sheet ? '.model-favorite, .model-filter-favorites, .model-search input' : '.model-filter-favorites, .model-search input')].every(element => element.getBoundingClientRect().height >= 44),
      namesFit: rows.every(row => {
        const text = row.querySelector('.model-row-text');
        const check = row.querySelector('.model-current');
        const star = row.querySelector('.model-favorite');
        return text.scrollWidth <= text.clientWidth && text.getBoundingClientRect().right <= check.getBoundingClientRect().left && check.getBoundingClientRect().right <= star.getBoundingClientRect().left;
      }),
      readable: rows.every(row => getComputedStyle(row.querySelector('.model-row-name')).fontSize === '16px'),
      contained: !sheet || sheet.scrollWidth <= sheet.clientWidth,
      separateRows: rows.every((row, index) => index === 0 || row.getBoundingClientRect().top >= rows[index - 1].getBoundingClientRect().bottom - 1),
    };
  })()`),
  ).toEqual({
    aligned: true,
    toolbar: true,
    favoriteIcon: true,
    namesClamped: true,
    fullIdentity: true,
    touchTargets: true,
    namesFit: true,
    readable: true,
    contained: true,
    separateRows: true,
  });
};

// Pinned or not, a provider's title stays solid and leaves the list's right edge to the scroll bar,
// which a phone draws over the list rather than beside it.
const checkTitlesClearScrollBar = async (page: Page) => {
  await page.locator('.model-list').evaluate((list) => {
    const section = list.querySelectorAll('.model-section')[1];

    if (!section) throw new Error('The list has one section.');

    list.scrollTop +=
      section.getBoundingClientRect().top - list.getBoundingClientRect().top - list.clientTop + 20;
  });
  await expect
    .poll(() =>
      page.locator('.model-list').evaluate((list) => {
        const box = list.getBoundingClientRect();
        const edge = box.left + list.clientLeft + list.clientWidth;
        const bar = 6;
        const titles = [...list.querySelectorAll('.model-section-title')];

        return {
          // Across the top of the list's view, where a virtualized list pins it a little high.
          pinned: titles.some((title) => {
            const { top, bottom } = title.getBoundingClientRect();

            return top <= box.top + list.clientTop + 1 && bottom > box.top + list.clientTop + 8;
          }),
          clear: titles.every((title) => title.getBoundingClientRect().right <= edge - bar),
          solid: titles.every(
            (title) => getComputedStyle(title).backgroundColor !== 'rgba(0, 0, 0, 0)',
          ),
        };
      }),
    )
    .toEqual({ pinned: true, clear: true, solid: true });
};

const checkSelectionAndDismissal = async (page: Page, beforeSelection: string) => {
  await search(page, 'model-179');
  await expect(firstRow(page)).toHaveAttribute('aria-disabled', 'true');

  // A real click on the unavailable row, which Playwright's own click waits out as disabled.
  const box = await firstRow(page).boundingBox();

  if (!box) throw new Error('The unavailable row has no box.');

  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(selected(page)).toHaveText(beforeSelection);
  await page.getByLabel('Clear model search', { exact: true }).click();
  await status(page, '180 of 180');
  await search(page, 'model-178');
  await expect(firstRow(page)).toContainText('model-178');
  await page.locator('[aria-label^="Add Model 178"]').click();
  await expect(page.locator('[aria-label^="Remove Model 178"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  answerFavorite();
  await expect(page.locator('[aria-label^="Add Model 178"]')).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await expect(page.getByRole('alert')).toContainText(
    "Couldn't add Model 178 with a very long descriptive name to favorites",
  );
  await expect(page.getByRole('alert')).toContainText('Fixture favorite unavailable');
  await holds(
    page,
    `document.querySelector('.model-picker-footer').getBoundingClientRect().bottom <= innerHeight`,
  );
  await expect(selected(page)).toHaveText(beforeSelection);
  await expect(grid(page)).toBeAttached();
  await firstRow(page).focus();
  await closedWith(page, 'Enter');
  await expect(selected(page)).toHaveText('model-178');
  await focusTrigger(page);
  await open(page);
  await firstRow(page).focus();
  await closedWith(page, 'Escape');
  await focusTrigger(page);
  await open(page);
  await page.locator(INPUT).focus();
  await closedWith(page, 'Escape');
  await focusTrigger(page);
};

const checkVirtualScroll = async (page: Page) => {
  await holds(
    page,
    `(() => {
    const grid = document.querySelector('.model-list');
    grid.scrollTop = grid.scrollHeight;
    return [...document.querySelectorAll('.model-row')].some(row => row.textContent.includes('model-95'));
  })()`,
  );
  await checkGeometry(page);
  expect(await page.locator('.model-row').count()).toBeLessThan(180);
  await page.locator('.model-list').evaluate((list) => {
    list.scrollTop = 0;
  });
  await expect(firstRow(page)).toContainText('model-0');
};

const atWidth = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 740 });
  await page.reload();
  await expect(selected(page)).toHaveText('model-0');
};

const switchTo = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).click();

const checkCatalog = async (page: Page, width: number, name: string, count: string) => {
  await atWidth(page, width);
  await switchTo(page, name);
  await open(page);
  await status(page, `${count} of ${count}`);
  await checkGeometry(page);
};

test.use({ reducedMotion: 'reduce' });

let requests: unknown[];
let answerFavorite: () => void;

test.beforeEach(async ({ page, openFixture }) => {
  requests = [];

  const answered = new Promise<void>((resolve) => {
    answerFavorite = resolve;
  });

  await fakeBackend(page, async (request) => {
    requests.push({ path: new URL(request.url).pathname, body: await request.json() });
    await answered;

    return Response.json({ error: 'Fixture favorite unavailable' }, { status: 503 });
  });
  // Bun's test bundle keeps React Aria's test-only virtualization switch.
  await page.addInitScript(() => {
    Object.assign(globalThis, { process: { env: { VIRT_ON: '1' } } });
  });
  await openFixture(new URL('./ModelPicker.fixture.tsx', import.meta.url));
  await expect(page.locator(TRIGGER)).toBeAttached();
});

// oxlint-disable-next-line visor/comments -- happy-dom has no layout or virtual scrolling
// Layout at each width, phone sheets, virtual scrolling and choosing a row need Chrome; the filters,
// catalogs and thinking menu's keys are in ModelPicker.test.tsx.
for (const width of [390, 320, 1440]) {
  test(`keeps model search, favorites, virtualization and selection at ${width}px`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: width === 320 ? 'no-preference' : 'reduce' });
    await atWidth(page, width);

    const beforeSelection = (await selected(page).textContent()) ?? '';

    await open(page);
    await checkPresentation(page, width);
    await checkGeometry(page);
    await holds(
      page,
      `[...document.querySelectorAll('.model-row-name')].some(name => name.scrollWidth > name.clientWidth)`,
    );
    await screenshot(page, `model-${width}`);
    await checkVirtualScroll(page);

    if (width <= 760) {
      await checkTitlesClearScrollBar(page);
      await page.locator('.model-list').evaluate((list) => {
        list.scrollTop = 0;
      });
      await checkProviderChips(page, width);
    }

    await checkSelectionAndDismissal(page, beforeSelection);
    expect(requests).toEqual([FAVORITE]);
  });
}

test('the default model picks and resets in a phone sheet', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await switchTo(page, 'Switch context');

  const defaultTrigger = page.locator('[aria-label^="Default model:"]');

  await defaultTrigger.focus();
  await page.keyboard.press('Enter');
  await sheetOpen(page);
  await search(page, 'model-179');
  await firstRow(page).focus();
  await closedWith(page, 'Enter');
  await expect(selected(page)).toHaveText('model-179');
  await defaultTrigger.focus();
  await page.keyboard.press('Enter');
  await sheetOpen(page);
  await screenshot(page, 'model-320-default');
  await page.locator('.model-picker-reset').click();
  await expect(grid(page)).toHaveCount(0);
  await expect(selected(page)).toHaveText('none');
});

test('a refused model keeps its name beside its tag and a finger-sized Try it again on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await switchTo(page, 'Refused model');
  await open(page);
  await sheetOpen(page);

  const retry = page.locator('.model-picker-alert').getByRole('button', { name: 'Try it again' });

  const name = page
    .locator('.model-row')
    .filter({ hasText: 'Claude Opus 5.5' })
    .locator('.model-row-name');

  await expect(retry).toBeVisible();
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  expect(
    await retry.evaluate((button) => button.getBoundingClientRect().height),
  ).toBeGreaterThanOrEqual(44);
  expect(
    await retry.evaluate((button) => Number.parseFloat(getComputedStyle(button).fontSize)),
  ).toBeGreaterThanOrEqual(14);
  expect(await name.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});

test('the thinking menu opens as a phone sheet and gives focus back', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });

  const thinking = page.locator('[aria-label^="Thinking (applies to next request)"]');

  await thinking.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu')).toBeAttached();
  await holds(
    page,
    `!!document.querySelector('.bottom-sheet-overlay[data-expanded]:not([data-entering])') && !document.querySelector('.bottom-sheet-content [inert]')`,
  );
  await expect(page.locator('.bottom-sheet')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(thinking).toBeFocused();
});

test('the model sheet opens all the way up as the keyboard goes, the first time and after', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await atWidth(page, 390);
  await switchTo(page, 'Realistic catalog');

  for (const opening of ['first', 'second']) {
    await openAsKeyboardCloses(page, () => page.locator(TRIGGER).click());
    await expect(page.locator('.bottom-sheet-overlay:not([data-entering])')).toBeAttached();
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    );
    await screenshot(page, `model-390-${opening}-open`);
    await sheetAtRest(page);

    if (opening === 'first') {
      await checkTitlesClearScrollBar(page);
      await screenshot(page, 'model-390-pinned-title');
    }

    await page.getByRole('button', { name: 'Close model' }).click();
    await expect(grid(page)).toHaveCount(0);
  }
});

for (const width of [320, 1440]) {
  test(`the small catalog lays out at ${width}px`, async ({ page }) => {
    await checkCatalog(page, width, 'Switch catalog', '5');
    await screenshot(page, `model-${width}-small-catalog`);
    await closedWith(page, 'Escape');
  });
}

for (const width of [320, 390, 1440]) {
  test(`the realistic catalog keeps rows compact at ${width}px`, async ({ page }) => {
    await checkCatalog(page, width, 'Realistic catalog', '10');
    expect(
      await page.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.model-row')];
      return {
        oneLine: rows.every(row => row.querySelector('.model-row-name').getBoundingClientRect().height === 24),
        compact: rows.every(row => row.getBoundingClientRect().height <= 44),
      };
    })()`),
    ).toEqual({ oneLine: true, compact: true });
    await screenshot(page, `model-${width}-realistic-10`);
    await closedWith(page, 'Escape');
  });
}

test.describe('with Vim on', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Search models is a Vim prompt, and Ctrl+J and Ctrl+K go between it and the models', async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./ModelPicker.fixture.tsx', import.meta.url), { search: '?vim' });
    await page.getByRole('button', { name: 'Realistic catalog' }).click();
    await open(page);

    const search = page.locator(INPUT);
    const prompt = page.locator('.model-search-field');
    const rows = page.locator('.model-row');
    const focused = page.locator('.model-row:focus');

    const [first, second] = await Promise.all(
      [0, 1].map((index) => rows.nth(index).getAttribute('aria-label')),
    );

    await expect(search).toBeFocused();
    await expect(prompt.locator('.vim-mode')).toHaveText('INSERT');
    await page.keyboard.type('gpt');
    await page.keyboard.press('Escape');
    await expect(prompt).toHaveAttribute('data-vim-mode', 'normal');
    await expect(prompt.locator('.vim-mode')).toHaveText('NORMAL');
    await expect(search).toHaveValue('gpt');
    await screenshot(page, 'model-vim-normal');
    await expect(grid(page)).toBeAttached();

    await page.keyboard.press('d');
    await page.keyboard.press('d');
    await expect(search).toHaveValue('');
    await page.keyboard.press('Control+j');
    await expect(focused).toHaveAttribute('aria-label', first ?? '');
    await page.keyboard.press('j');
    await expect(focused).toHaveAttribute('aria-label', second ?? '');
    await page.keyboard.press('k');
    await expect(focused).toHaveAttribute('aria-label', first ?? '');
    await page.keyboard.press('Control+k');
    await expect(search).toBeFocused();
    await expect(prompt).toHaveAttribute('data-vim-mode', 'normal');

    await page.keyboard.press('i');
    await expect(prompt).toHaveAttribute('data-vim-mode', 'insert');
    await page.keyboard.press('Escape');
    await closedWith(page, 'Escape');
    await focusTrigger(page);
  });
});
