import type { Page } from '@playwright/test';
import type { HomeCard } from '@visor/shared/home-cards';
import { type HomeCardPreset, homeCardPresets } from '@visor/shared/home-grid';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { todo } from '@/web/todos/todo.fixture';

import { homeBackend, MINUTE, noonZone, SERVERS } from './home-backend.fixture';

// What Home shows and does is in Home.test.tsx; this is its layout at each width, a load without a
// shift, and where focus goes from the keyboard and Vim.
test.use({ timezoneId: noonZone() });

type HomeOptions = Omit<NonNullable<Parameters<typeof homeBackend>[0]>, 'todos'> & {
  width?: number;
  /** How many cards Home shows once it has loaded; the default three without. */
  shown?: number;
};

// Hold the dashboard to see Home while it loads; otherwise wait for it to land.
const open = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  { width = 1280, shown = 3, ...options }: HomeOptions = {},
) => {
  const backend = homeBackend(options);

  await fakeBackend(page, backend.handleRequest);
  await page.setViewportSize({ width, height: 900 });
  await openFixture(new URL('./Home.fixture.tsx', import.meta.url));

  if (options.held || options.linkedHeld || options.reading) {
    await expect(page.locator('.new-chat-splash h1')).toBeAttached();

    return backend;
  }

  await expect(page.locator('.home-card')).toHaveCount(shown);
  await expect(page.locator('[aria-busy]')).toHaveCount(0);

  return backend;
};

const screenshot = async (page: Page, name: string) => {
  const directory = process.env.HOME_SCREENSHOT_DIR;

  if (directory) await page.screenshot({ path: `${directory}/${name}.png` });
};

test('dismisses a Needs you row from the keyboard, and focus goes on to the row that takes its place', async ({
  page,
  openFixture,
}) => {
  const overdue = {
    ...todo,
    id: 'todo-overdue',
    title: 'Pay the water bill',
    dueAt: new Date(Date.now() - 10 * MINUTE).toISOString(),
  };

  await open(page, openFixture, { extra: [overdue] });

  const rows = page.locator('.home-card:first-child .home-rows > li');
  const row = rows.filter({ hasText: 'Pay the water bill' });

  await row.locator('.home-row').focus();
  await page.keyboard.press('Shift+F10');
  await expect(page.locator(':focus')).toHaveText('Dismiss');
  await page.keyboard.press('Enter');
  await expect(row).toHaveCount(0);
  await expect(rows.first().locator('.home-row')).toBeFocused();
  await expect(page.locator(':focus')).toContainText('Fix PROJ-1');
});

type RowLayout = {
  title: string;
  detail: string;
  /** The title shows cut short, with an ellipsis. */
  truncated: boolean;
  /** The whole title and the whole detail are too wide to share the row's line. */
  tooWide: boolean;
  /** The whole title is wider than the row's line on its own. */
  titleTooWide: boolean;
  /** Every part of the detail shows in full, inside the row. */
  whole: boolean;
  /** The detail sits on a line below the title's. */
  wrapped: boolean;
  /** The detail starts where the title's text does, or sits on the title's line. */
  aligned: boolean;
  /** A row's Start button, if it has one, is centred on the row. */
  centred: boolean;
  /** The detail's last part, like a ticket key, shows whole however long the words before it. */
  endWhole: boolean;
};

// Where each Needs you row puts its detail, like "Waiting for approval · TEST-428", against its title.
const needsYouRows = async (page: Page): Promise<RowLayout[]> => {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  return page.locator('.home-card:first-child .home-rows > li').evaluateAll((items) =>
    items.map((item) => {
      const row = item.querySelector<HTMLElement>('.home-row');
      const body = item.querySelector<HTMLElement>('.needs-you-row-body');
      const title = item.querySelector<HTMLElement>('.home-row-text');
      const detail = item.querySelector<HTMLElement>('.needs-you-detail');
      const start = item.querySelector<HTMLElement>('.home-start');

      if (!row || !body || !title || !detail)
        throw new Error('A Needs you row has no title or detail.');

      const box = row.getBoundingClientRect();
      const line = body.getBoundingClientRect().width;
      const gap = Number.parseFloat(getComputedStyle(body).columnGap) || 0;
      const text = title.getBoundingClientRect();
      const meta = detail.getBoundingClientRect();
      const wrapped = meta.top >= text.bottom - 1;
      const parts = [...detail.children].map((part) => part.getBoundingClientRect());

      return {
        title: title.textContent ?? '',
        detail: [...detail.children].map((part) => part.textContent).join(' · '),
        endWhole: [...detail.children]
          .slice(1)
          .every((part) => part.scrollWidth <= part.clientWidth),
        truncated: title.scrollWidth > title.clientWidth,
        tooWide: title.scrollWidth + gap + meta.width > line + 1,
        titleTooWide: title.scrollWidth > line + 1,
        whole:
          detail.scrollWidth <= detail.clientWidth &&
          parts.every((part) => part.left >= box.left && part.right <= box.right + 0.5),
        wrapped,
        aligned: wrapped ? Math.abs(meta.left - text.left) < 1 : meta.left >= text.right,
        centred:
          !start ||
          Math.abs(
            start.getBoundingClientRect().top +
              start.getBoundingClientRect().height / 2 -
              (box.top + box.height / 2),
          ) < 1,
      };
    }),
  );
};

for (const width of [1280, 390]) {
  test(`a Needs you row too long for its detail puts the whole detail under its title at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, { quiet: true, linked: true, width });
    await expect(page.locator('.home-card:first-child .home-row')).toHaveCount(2);

    const rows = await needsYouRows(page);

    // GLaDOS's long titles leave no room beside them, so each detail takes a line of its own, keys
    // and all. GLaDOS itself is each row's mark, at its end on the title's line.
    expect(rows.map(({ detail }) => detail).sort()).toEqual([
      'Waiting for approval · TEST-412',
      'Wheatley asks a question',
    ]);
    expect(rows.every((row) => row.whole && row.wrapped && row.aligned && row.centred)).toBe(true);
    await expect(page.getByText('TEST-412', { exact: true })).toBeVisible();

    const marks = page.locator('.home-card:first-child .home-row').getByRole('img', {
      name: 'On GLaDOS',
    });

    await expect(marks).toHaveCount(2);

    for (const mark of await marks.all()) {
      const [end, title] = await Promise.all([
        mark.boundingBox(),
        mark.locator('xpath=..').locator('.home-row-text').boundingBox(),
      ]);

      expect(end && title && end.x >= title.x + title.width - 1).toBe(true);
      expect(
        end && title && Math.abs(end.y + end.height / 2 - (title.y + title.height / 2)),
      ).toBeLessThan(2);
    }
  });

  test(`a Needs you row's detail shares the title's line only when the whole title fits beside it, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const passport = {
      ...todo,
      id: 'todo-passport',
      title: 'Renew the passport before the summer trip',
      dueAt: new Date(Date.now() - 10 * MINUTE).toISOString(),
    };

    await open(page, openFixture, { width, extra: [passport], wordy: true });

    const rows = await needsYouRows(page);

    expect(rows.length).toBeGreaterThan(2);
    expect(
      rows.filter((row) => !(row.whole && row.aligned && row.centred && row.endWhole)),
    ).toEqual([]);

    // One rule for every row: the detail wraps exactly when the whole title and the detail don't
    // fit together, and a title is cut short only when it's wider than its line on its own.
    expect(rows.filter((row) => row.wrapped !== row.tooWide)).toEqual([]);
    expect(rows.filter((row) => row.truncated && !row.wrapped)).toEqual([]);
    expect(rows.filter((row) => row.truncated !== row.titleTooWide)).toEqual([]);

    // A short ticket keeps its detail beside it, and the long todo's goes underneath; on a wide
    // screen its title then fits whole.
    expect(rows.find((row) => row.title === 'Fix PROJ-4')).toMatchObject({ wrapped: false });
    expect(
      rows.find((row) => row.title.endsWith('Renew the passport before the summer trip')),
    ).toMatchObject(width === 1280 ? { wrapped: true, truncated: false } : { wrapped: true });
  });
}

test('opening a row on an instance that does not answer says so, and Home stays', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { quiet: true, linked: true });

  const row = page
    .locator('.home-card:first-child .home-rows > li')
    .filter({ hasText: 'TEST-412' });

  await row.locator('.home-row').click();
  await expect(row.getByRole('status')).toHaveText("GLaDOS isn't answering.");
  await expect(page.locator('.app-shell')).toHaveAttribute('data-location', '/');
});

test("picking a linked instance's item from All says when that instance does not answer", async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { linked: true });
  await page.getByRole('button', { name: /^All/ }).click();

  // The menu has room, so its line names the instance in full beside its badge.
  const item = page.getByRole('menuitem').filter({ hasText: 'TEST-412' });
  const named = item.locator('.instance-name');

  await expect(named.locator('.instance-badge + span')).toHaveText('GLaDOS');
  await expect(named.locator('.instance-badge')).toBeVisible();
  await expect(item.locator('[slot="description"]')).toContainText('GLaDOS · TEST-412');
  await item.click();
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('.home-card').first().getByRole('status')).toHaveText(
    "GLaDOS isn't answering.",
  );
});

test('stacks the cards on a phone', async ({ page, openFixture }) => {
  await open(page, openFixture, { homeAssistant: true, width: 390 });
  await expect(page.locator('.home-weather:not([data-skeleton])')).toBeAttached();
  expect(
    await page.locator('.home-card').evaluateAll((elements) => {
      const cards = elements.map((card) => card.getBoundingClientRect());

      return cards.every(
        (card, index) =>
          card.left === cards[0]?.left &&
          (index === 0 || card.top >= (cards[index - 1]?.bottom ?? 0)),
      );
    }),
  ).toBe(true);
  await screenshot(page, 'home-phone');
});

const layout = (page: Page) =>
  page.evaluate(() => {
    const rect = (selector: string) => {
      const element = document.querySelector(selector);

      if (!element) throw new Error(`No ${selector}.`);

      return element.getBoundingClientRect();
    };

    const cards = [...document.querySelectorAll('.home-card')].map((card) =>
      card.getBoundingClientRect(),
    );

    const field = rect('.home-card input[aria-label="Add a todo"]');
    const add = rect('.home-card .todo-capture-submit');

    return {
      widths: cards.map((card) => Math.round(card.width)),
      heights: cards.map((card) => Math.round(card.height)),
      addInsideField: add.left >= field.left && add.right <= field.right,
      overflow: [document.documentElement, document.querySelector('.new-chat-splash')].map(
        (element) => (element ? element.scrollWidth - element.clientWidth : -1),
      ),
    };
  });

for (const width of [1440, 390, 320])
  test(`spreads the cards wide and even on a large screen, and never scrolls sideways at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, { width });

    const { widths, heights, addInsideField, overflow } = await layout(page);

    expect(overflow).toEqual([0, 0]);
    expect(addInsideField).toBe(true);

    if (width === 1440) {
      // Past the composer's 960px, so each card has more room than a third of it.
      expect(widths.every((cardWidth) => cardWidth > 340)).toBe(true);
      expect(new Set(heights).size).toBe(1);
    }
  });

type Boxes = Record<'.home-weather' | '.home-summary' | '.home-card', number[][]>;

// Where the weather and summary lines and each card sit, rounded to the pixel.
const boxes = (page: Page): Promise<Boxes> =>
  page.evaluate(() => {
    const place = (selector: string) =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();

        return [left, top, width, height].map(Math.round);
      });

    return {
      '.home-weather': place('.home-weather'),
      '.home-summary': place('.home-summary'),
      '.home-card': place('.home-card'),
    };
  });

// The lines are centred text as wide as their words, so only their height and place down the page count.
const vertical = (box?: number[]) => box?.slice(1).filter((_, index) => index !== 1);

const expectNoShift = (loading: Boxes, loaded: Boxes) => {
  expect(loaded['.home-weather'].map(vertical)).toEqual(loading['.home-weather'].map(vertical));
  expect(loaded['.home-summary'].map(vertical)).toEqual(loading['.home-summary'].map(vertical));
  // Stacked, each card is as tall as what it shows, which its bones took from the last visit.
  expect(loaded['.home-card']).toEqual(loading['.home-card']);
};

// Once the fonts are in and what Home showed is kept, as a visit that settles keeps it.
const settle = (page: Page) =>
  page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });

/** Opens Home again, holding the dashboard until the returned release, as a slow server would. */
const reloadHeld = async (page: Page) => {
  const { promise: held, resolve: release } = Promise.withResolvers<void>();

  await page.route('**/api/dashboard', async (route) => {
    await held;
    await route.fallback();
  });
  await page.reload();
  await expect(page.locator('[role="status"][aria-busy="true"]')).toBeAttached();

  return release;
};

for (const width of [1440, 390])
  test(`holds the lines and cards Home last showed with a skeleton while the dashboard loads, then swaps without a shift at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const name = width === 1440 ? 'desktop' : 'phone';

    await open(page, openFixture, { homeAssistant: true, width });
    await expect(page.locator('.home-weather:not([data-skeleton])')).toBeAttached();
    await settle(page);

    const release = await reloadHeld(page);

    try {
      await settle(page);
      await screenshot(page, `home-loading-${name}`);

      const loading = await boxes(page);

      expect(loading['.home-weather']).toHaveLength(1);
      release();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
      await settle(page);
      await screenshot(page, `home-loaded-${name}`);
      expectNoShift(loading, await boxes(page));
    } finally {
      release();
    }
  });

for (const width of [1440, 390])
  test(`leaves no gap under the greeting without weather or anything to sum up, and the next visit holds that shape, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, { homeAssistant: true, weather: false, quiet: true, width });
    await expect(page.getByText('All clear')).toBeVisible();
    await settle(page);
    await expect(page.locator('.home-weather, .home-summary')).toHaveCount(0);

    // The cards follow the greeting by the splash's gap and their own margin, nothing more.
    const gap = await page.evaluate(() => {
      const greeting = document.querySelector('.new-chat-splash h1');
      const cards = document.querySelector('.home-cards');
      const splash = document.querySelector('.new-chat-splash');

      if (!greeting || !cards || !splash) throw new Error('Home has no greeting or cards.');

      return {
        between: cards.getBoundingClientRect().top - greeting.getBoundingClientRect().bottom,
        spacing:
          Number.parseFloat(getComputedStyle(splash).rowGap) +
          Number.parseFloat(getComputedStyle(cards).marginTop),
      };
    });

    expect(Math.abs(gap.between - gap.spacing)).toBeLessThan(1);

    const settled = await boxes(page);

    if (width < 761) {
      // Stacked, All clear's card ends under its words rather than at the bottom of its rows.
      const below = await page.getByRole('region', { name: 'Needs you' }).evaluate((card) => {
        const empty = card.querySelector('.home-empty-state');

        if (!empty) throw new Error('Needs you has no empty state.');

        return card.getBoundingClientRect().bottom - empty.getBoundingClientRect().bottom;
      });

      expect(below).toBeLessThanOrEqual(22);
    }

    const release = await reloadHeld(page);

    try {
      const loading = await boxes(page);

      release();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
      await settle(page);

      const loaded = await boxes(page);

      expectNoShift(loading, loaded);
      expect(loaded).toEqual(settled);
    } finally {
      release();
    }
  });

// Five overdue todos whose titles leave no room for their detail beside them, so Needs you is full
// of its tallest rows: a title over a detail.
const fullNeeds = Array.from({ length: 5 }, (_, index) => ({
  ...todo,
  id: `todo-long-${index}`,
  title: `Renew the passport before the summer trip, reminder ${index + 1}`,
  dueAt: new Date(Date.now() - (10 + index) * MINUTE).toISOString(),
}));

// The greeting, and each card's place and size, to the pixel.
const block = (page: Page) =>
  page.evaluate(() =>
    ['.new-chat-splash h1', '.home-card'].flatMap((selector) =>
      [...document.querySelectorAll(selector)].map((element) => {
        const { left, top, width, height } = element.getBoundingClientRect();

        return [left, top, width, height].map(Math.round);
      }),
    ),
  );

for (const width of [1440, 1024])
  for (const full of [true, false])
    test(`side by side, the cards keep one height from loading to ${full ? 'five two-line rows' : 'no rows'}, so the block never moves, at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await open(page, openFixture, { width, quiet: true, extra: full ? fullNeeds : [] });
      await settle(page);

      const release = await reloadHeld(page);

      try {
        await settle(page);

        const loading = await block(page);

        release();
        await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);

        const rows = page.locator('.home-card:first-child .home-rows > li');

        if (full) {
          await expect(rows).toHaveCount(5);
          expect((await needsYouRows(page)).every((row) => row.wrapped)).toBe(true);
        } else await expect(page.getByText('All clear')).toBeVisible();

        expect(await block(page)).toEqual(loading);
        // Whatever they hold fits inside them.
        expect(
          await page
            .locator('.home-card')
            .evaluateAll((cards) => cards.every((card) => card.scrollHeight <= card.clientHeight)),
        ).toBe(true);
      } finally {
        release();
      }
    });

// Each card's rows from the top of the card: where each starts and how tall it is.
const rowPlaces = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.home-card')].map((card) => {
      const top = card.getBoundingClientRect().top;

      return [...card.querySelectorAll('.home-rows > li')].map((row) => {
        const box = row.getBoundingClientRect();

        return [box.top - top, box.height].map(Math.round);
      });
    }),
  );

for (const width of [1280, 1600])
  test(`each card's bones keep the rows' places and heights, so the rows land on them, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, { width, extra: fullNeeds });
    await settle(page);

    const release = await reloadHeld(page);

    try {
      await settle(page);

      const loading = await rowPlaces(page);

      release();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
      await settle(page);

      const loaded = await rowPlaces(page);

      expect(loaded).toHaveLength(loading.length);

      // The bones fill a card, so a card with fewer rows than they leaves the rest empty.
      loaded.forEach((rows, card) => {
        expect(rows.length).toBeGreaterThan(0);
        expect(loading[card]?.slice(0, rows.length)).toEqual(rows);
      });
    } finally {
      release();
    }
  });

const EMPTY = ['All clear', 'Free for the rest of today', 'Nothing to do'];

for (const width of [1280, 390])
  test(`says no card is empty while what it lists is still coming, then shows the items at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const dashboard = Promise.withResolvers<void>();
    const linked = Promise.withResolvers<void>();
    const name = width === 1280 ? 'desktop' : 'phone';

    try {
      // Nothing of this instance's own needs the owner, so Needs you waits on GLaDOS's items, and
      // Today on the other calendars' first read.
      const backend = await open(page, openFixture, {
        width,
        quiet: true,
        linked: true,
        held: dashboard.promise,
        linkedHeld: linked.promise,
        reading: true,
      });

      await expect(page.locator('[role="status"][aria-busy="true"]')).toBeAttached();
      await screenshot(page, `cards-loading-${name}`);

      for (const text of EMPTY) await expect(page.getByText(text)).toHaveCount(0);

      dashboard.resolve();

      const needsYou = page.getByRole('region', { name: 'Needs you' });
      const today = page.getByRole('region', { name: 'Today' });

      // The dashboard has landed, but the linked instances and the other calendars haven't.
      await expect(page.locator('[role="status"][aria-busy="true"]')).toHaveCount(0);
      await expect(needsYou).toHaveAttribute('aria-busy', 'true');
      await expect(today).toHaveAttribute('aria-busy', 'true');
      await screenshot(page, `cards-waiting-${name}`);

      for (const text of EMPTY.slice(0, 2)) await expect(page.getByText(text)).toHaveCount(0);

      linked.resolve();
      await expect(needsYou.getByText('TEST-412', { exact: true })).toBeVisible();

      backend.finishReading();
      await page.evaluate('window.refetchDashboard()');
      await expect(today.getByText('Design review')).toBeVisible();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
    } finally {
      dashboard.resolve();
      linked.resolve();
    }
  });

test('on a phone, a return visit holds each card and the summary where they last stood while a linked instance answers', async ({
  page,
  openFixture,
}) => {
  // Nothing of this instance's own needs the owner, so Needs you and the summary wait on GLaDOS.
  await open(page, openFixture, { width: 390, quiet: true, linked: true });
  await expect(page.getByText('TEST-412', { exact: true })).toBeVisible();
  await settle(page);

  const settled = await boxes(page);
  const linked = Promise.withResolvers<void>();

  await page.route('**/api/link/now', async (route) => {
    await linked.promise;
    await route.fallback();
  });

  const release = await reloadHeld(page);

  try {
    expectNoShift(await boxes(page), settled);
    release();
    await expect(page.locator('[role="status"][aria-busy="true"]')).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Needs you' })).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expectNoShift(await boxes(page), settled);
    linked.resolve();
    await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);
    await settle(page);
    expectNoShift(await boxes(page), settled);
  } finally {
    release();
    linked.resolve();
  }
});

test('on a phone, a return visit keeps the summary on the lines it last took while it says what it knows so far', async ({
  page,
  openFixture,
}) => {
  const summary = page.locator('.home-summary');

  // A todo that needs the owner, and the meeting in an hour only once the other calendars' first
  // read finishes, so until then the summary knows only the todo.
  const options = {
    width: 390,
    quiet: true,
    reading: true,
    extra: [{ ...todo, dueAt: new Date().toISOString() }],
  };

  const first = await open(page, openFixture, options);

  first.finishReading();
  await page.evaluate('window.refetchDashboard()');
  await expect(summary).toContainText('Your next meeting is at');
  await expect(page.locator('[aria-busy]')).toHaveCount(0);
  await settle(page);

  const settled = await boxes(page);
  const next = homeBackend(options);

  await fakeBackend(page, next.handleRequest);
  await page.reload();
  await expect(summary).toHaveText('1 thing needs you.');
  expectNoShift(await boxes(page), settled);
  next.finishReading();
  await page.evaluate('window.refetchDashboard()');
  await expect(summary).toContainText('Your next meeting is at');
  await settle(page);
  expectNoShift(await boxes(page), settled);
});

test('with Vim on, the cards are panes that Ctrl+H and Ctrl+L cross and j and k step through', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { homeAssistant: true });
  await page.evaluate('window.vimMode(true)');
  await page.locator('.home-card .home-row').first().focus();

  const focused = page.locator(':focus');
  const card = page.locator('.home-card:has(:focus) h2');
  const start = (await card.textContent()) ?? '';
  const row = (await focused.textContent()) ?? '';

  await page.keyboard.press('j');
  await expect(focused).not.toHaveText(row);

  // The cards sit side by side or stacked, as the width allows.
  const beside = await page.evaluate(() => {
    const [a, b] = document.querySelectorAll('.home-card');

    return !!a && !!b && b.getBoundingClientRect().left > a.getBoundingClientRect().right;
  });

  await page.keyboard.press(beside ? 'Control+l' : 'Control+j');
  await expect(card).toHaveCount(1);
  await expect(card).not.toHaveText(start);
  await page.keyboard.press(beside ? 'Control+h' : 'Control+k');
  await expect(card).toHaveText(start);
});

for (const width of [390, 1280]) {
  test(`empty cards say so, centred in the card, at ${width}px`, async ({ page, openFixture }) => {
    await open(page, openFixture, { quiet: true, width });
    await screenshot(page, `all-clear-${width}`);

    for (const [card, title] of [
      ['Needs you', 'All clear'],
      ['Today', 'Free for the rest of today'],
      ['Todos', 'Nothing to do'],
    ] as const) {
      const section = page.getByRole('region', { name: card });
      const empty = section.locator('.home-empty-state');

      await expect(empty).toContainText(title);

      const [box, mark] = await Promise.all([
        section.boundingBox(),
        empty.locator('.home-empty-state-mark').boundingBox(),
      ]);

      if (!box || !mark) throw new Error(`${card} or its mark has no box.`);

      // Centred across the card, and below the header rather than up against it.
      expect(Math.abs(mark.x + mark.width / 2 - (box.x + box.width / 2))).toBeLessThan(2);
      expect(mark.y - box.y).toBeGreaterThan(60);
    }
  });
}

// The clock across the top, then Needs you two columns wide, Working and Todos.
const CUSTOM: HomeCard[] = [
  { id: 'clock', kind: 'clock', width: 3 },
  { id: 'needs', kind: 'needs', width: 2 },
  { id: 'working', kind: 'working' },
  { id: 'todos', kind: 'todos' },
];

for (const width of [1440, 1024, 780, 700, 390])
  test(`a customized Home keeps every card inside its columns at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture, { width, cards: CUSTOM, shown: 4 });

    const { grid, cards, overflow } = await page.evaluate(() => {
      const box = (element: Element) => {
        const { left, right, width: wide } = element.getBoundingClientRect();

        return { left: Math.round(left), right: Math.round(right), width: Math.round(wide) };
      };

      const list = document.querySelector('.home-cards');

      if (!list) throw new Error('No cards.');

      return {
        grid: box(list),
        cards: [...list.children].map(box),
        overflow: [document.documentElement, document.querySelector('.new-chat-splash')].map(
          (element) => (element ? element.scrollWidth - element.clientWidth : -1),
        ),
      };
    });

    expect(overflow).toEqual([0, 0]);
    expect(cards.every((card) => card.left >= grid.left && card.right <= grid.right)).toBe(true);
    // The clock takes the whole row, however wide the grid is.
    expect(cards[0]?.width).toBe(grid.width);

    // With less than 752px for them the cards stack full width; wider, Working takes a third.
    if (grid.width < 752) expect(cards.every((card) => card.width === grid.width)).toBe(true);
    else expect(Math.abs((cards[2]?.width ?? 0) - (grid.width - 32) / 3)).toBeLessThan(1);
  });

type Placed = { title: string; left: number; top: number; width: number; height: number };

// Each card's title and box against the grid's corner, in the page's order, and the grid's width.
const placed = (page: Page) =>
  page.locator('.home-cards').evaluate((grid) => {
    const origin = grid.getBoundingClientRect();

    return {
      width: origin.width,
      cards: [...grid.querySelectorAll(':scope > .home-card')].map((card): Placed => {
        const box = card.getBoundingClientRect();

        return {
          title: card.querySelector('h2')?.textContent ?? '',
          left: box.left - origin.left,
          top: box.top - origin.top,
          width: box.width,
          height: box.height,
        };
      }),
    };
  });

// Where a box of cells lands on a grid this wide: 12 columns and rows of 46px, 16px apart.
const cellsAt = (width: number, [x, y, w, h]: readonly number[]) => {
  const column = (width - 11 * 16) / 12;

  return {
    left: (x ?? 0) * (column + 16),
    top: (y ?? 0) * 62,
    width: (w ?? 0) * column + ((w ?? 0) - 1) * 16,
    height: (h ?? 0) * 46 + ((h ?? 0) - 1) * 16,
  };
};

const expectAt = (card: Placed | undefined, cells: ReturnType<typeof cellsAt>) => {
  for (const side of ['left', 'top', 'width', 'height'] as const)
    expect(Math.abs((card?.[side] ?? Number.NaN) - cells[side])).toBeLessThan(0.6);
};

test('lays a Home saved before the grid on 12 columns, as Home showed it, at 1280px', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { cards: CUSTOM, shown: 4 });

  const { width, cards } = await placed(page);

  // The clock across the top, three rows tall; Needs you two thirds wide, Working and Todos a
  // third, six rows each, under it.
  expect(cards.map(({ title }) => title)).toEqual(['Clock', 'Needs you', 'Working', 'Todos']);
  expectAt(cards[0], cellsAt(width, [0, 0, 12, 3]));
  expectAt(cards[1], cellsAt(width, [0, 3, 8, 6]));
  expectAt(cards[2], cellsAt(width, [8, 3, 4, 6]));
  expectAt(cards[3], cellsAt(width, [0, 9, 4, 6]));
});

// A Home laid out on the grid, saved in another order than it reads: Todos first across the top
// right, Needs you to its left, then Today under both.
const BOXED: HomeCard[] = [
  { id: 'today', kind: 'today', x: 0, y: 6, w: 12, h: 3 },
  { id: 'todos', kind: 'todos', x: 6, y: 0, w: 6, h: 6 },
  { id: 'needs', kind: 'needs', x: 0, y: 0, w: 6, h: 6 },
];

test('Tab and Vim go through the cards in reading order, not the order they were saved in', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { cards: BOXED, shown: 3 });

  const { width, cards } = await placed(page);

  expect(cards.map(({ title }) => title)).toEqual(['Needs you', 'Todos', 'Today']);
  expectAt(cards[1], cellsAt(width, [6, 0, 6, 6]));
  expectAt(cards[2], cellsAt(width, [0, 6, 12, 3]));

  // Tab from the page's start: each card's links in turn.
  const seen: string[] = [];

  await page.locator('.new-chat-splash h1').click();

  for (let step = 0; step < 24 && seen.length < 3; step++) {
    await page.keyboard.press('Tab');

    const title = await page
      .locator('.home-card:has(:focus) h2')
      .textContent({ timeout: 1000 })
      .catch(() => '');

    if (title && seen.at(-1) !== title) seen.push(title);
  }

  expect(seen).toEqual(['Needs you', 'Todos', 'Today']);

  // Vim: down from Needs you is Today, back up is Needs you, and right of it Todos. A move lands
  // on a card's first row, not the link in its header, which Tab still reaches.
  await page.evaluate('window.vimMode(true)');
  await page.locator('.home-card .home-row').first().focus();

  const focused = page.locator(':focus');

  await expect(focused).toContainText('Fix PROJ-1');

  for (const [key, row] of [
    ['Control+j', 'Design review'],
    ['Control+k', 'Fix PROJ-1'],
    ['Control+l', 'Water the plants'],
  ] as const) {
    await page.keyboard.press(key);
    await expect(focused).toHaveClass(/home-row/);
    await expect(focused).toContainText(row);
  }
});

test('stacks the same layout on a phone in reading order, each card no taller than its phone height', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, { cards: BOXED, shown: 3, width: 390 });

  const { width, cards } = await placed(page);

  expect(cards.map(({ title }) => title)).toEqual(['Needs you', 'Todos', 'Today']);

  // As tall as what each shows, up to six rows, six rows, then Today's three: no taller than a
  // list's medium.
  const most = [356, 356, 170];

  expect(cards.every((card, index) => Math.round(card.height) <= (most[index] ?? 0))).toBe(true);
  expect(cards.every((card) => card.left === 0 && Math.abs(card.width - width) < 0.6)).toBe(true);
  // One under another, 16px apart.
  expect(
    cards.every((card, index) => {
      const above = cards[index - 1];

      return !above || Math.round(card.top - (above.top + above.height)) === 16;
    }),
  ).toBe(true);
});

// One card of every kind, the weather's three ways.
const KINDS: HomeCard[] = [
  { id: 'needs', kind: 'needs' },
  { id: 'today', kind: 'today' },
  { id: 'todos', kind: 'todos' },
  { id: 'working', kind: 'working' },
  { id: 'clock', kind: 'clock' },
  { id: 'now', kind: 'weather' },
  { id: 'hours', kind: 'weather', shows: 'hourly' },
  { id: 'days', kind: 'weather', shows: 'daily' },
  { id: 'server', kind: 'server' },
  { id: 'busy', kind: 'containers' },
];

// Every kind stacked down the grid, each at the size `sized` gives it.
const stacked = (sized: Sized) => {
  let y = 0;

  return KINDS.map((card) => {
    const { w, h } = sized(card);
    const boxed = { ...card, x: 0, y, w, h };

    y += h;

    return boxed;
  });
};

// Whether anything a card shows reaches past its padding, down or across.
const overflowing = (page: Page) =>
  page.locator('.home-card').evaluateAll((cards) =>
    cards.flatMap((card) => {
      const box = card.getBoundingClientRect();
      const inset = Number.parseFloat(getComputedStyle(card).paddingBottom) + 1;

      const shown = [...card.querySelectorAll('*')].filter(
        (element) =>
          element.getBoundingClientRect().height > 0 &&
          getComputedStyle(element).position !== 'absolute' &&
          !element.closest('.sr-only'),
      );

      const bottom = Math.max(...shown.map((element) => element.getBoundingClientRect().bottom));
      const title = card.querySelector('h2')?.textContent ?? '';

      // Text that hides what doesn't fit without an ellipsis, like a reading on one line, a
      // forecast's slot or a server's line, is cut off mid-word.
      const cut = shown.filter((element) => {
        const style = getComputedStyle(element);

        return (
          ['hidden', 'clip'].includes(style.overflowX) &&
          style.textOverflow !== 'ellipsis' &&
          element.scrollWidth > element.clientWidth + 1
        );
      });

      return [
        ...(bottom > box.bottom - inset + 0.5 || card.scrollWidth > card.clientWidth
          ? [`${title}: ${Math.round(bottom - (box.bottom - inset))}px past`]
          : []),
        ...cut.map((element) => `${title}: ${element.className || element.tagName} cut across`),
      ];
    }),
  );

type Sized = (card: HomeCard) => { w: number; h: number };

const PRESETS: HomeCardPreset[] = ['small', 'medium', 'large'];

const SIZES: (readonly [string, Sized])[] = [
  ...PRESETS.map((preset) => [preset, (card: HomeCard) => homeCardPresets(card)[preset]] as const),
  ['one row across', () => ({ w: 12, h: 1 })],
  ['two rows, a third across', () => ({ w: 4, h: 2 })],
  ['tall and narrow', () => ({ w: 2, h: 12 })],
];

for (const [name, sized] of SIZES)
  test(`every kind fits its box ${name}`, async ({ page, openFixture }) => {
    await open(page, openFixture, {
      cards: stacked(sized),
      shown: KINDS.length,
      homeAssistant: true,
      working: true,
      servers: SERVERS,
    });
    await expect(page.getByRole('list', { name: 'Next days' })).toBeAttached();
    await expect(page.locator('.server-meter, .home-server-line').first()).toBeAttached();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(await overflowing(page)).toEqual([]);
  });

test('stacked on a phone, an empty card of every kind still shows what it says', async ({
  page,
  openFixture,
}) => {
  await open(page, openFixture, {
    cards: stacked((card) => homeCardPresets(card).medium),
    shown: KINDS.length,
    quiet: true,
    width: 390,
  });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));

  const empty = await page
    .locator('.home-empty-state')
    .evaluateAll((states) =>
      states.map((state) => Math.round(state.getBoundingClientRect().height)),
    );

  // Needs you, Today, Todos, the weather three ways, the server and the containers.
  expect(empty.length).toBeGreaterThanOrEqual(8);
  // Tall enough for its words at least, as its container queries count them, and its mark too where
  // its rows have room.
  expect(empty.filter((height) => height < 72)).toEqual([]);
  expect(empty.filter((height) => height >= 136).length).toBeGreaterThanOrEqual(3);
  expect(await overflowing(page)).toEqual([]);
});

// A touch phone, whose rows are at least 44px tall.
test.describe('on a touch phone', () => {
  test.use({ hasTouch: true, isMobile: true });

  test('every kind fits its box stacked on a phone', async ({ page, openFixture }) => {
    await open(page, openFixture, {
      cards: stacked((card) => homeCardPresets(card).large),
      shown: KINDS.length,
      homeAssistant: true,
      working: true,
      servers: SERVERS,
      width: 390,
    });
    await expect(page.getByRole('list', { name: 'Next days' })).toBeAttached();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    expect(await overflowing(page)).toEqual([]);
  });
});

test('a full Todos card still fits once one is checked off', async ({ page, openFixture }) => {
  const more = Array.from({ length: 6 }, (_, index) => ({
    ...todo,
    id: `todo-more-${index}`,
    title: `Sort shelf ${index + 1}`,
  }));

  await open(page, openFixture, {
    shown: 1,
    extra: more,
    cards: [{ id: 'todos', kind: 'todos', x: 0, y: 0, w: 4, h: 6 }],
  });
  await page
    .locator('.home-todo')
    .filter({ hasText: 'Water the plants' })
    .locator('.todo-check-box')
    .click();
  await expect(page.getByRole('status').filter({ hasText: 'Todo completed.' })).toBeAttached();
  await expect(page.getByRole('textbox', { name: 'Add a todo' })).toBeInViewport();
  expect(await overflowing(page)).toEqual([]);
});
