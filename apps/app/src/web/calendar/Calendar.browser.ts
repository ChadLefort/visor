// What the calendar does is in Calendar.test.tsx; this is its layout, phone widths, native focus and
// selection, what survives a reload, CodeMirror's prompt and Vim.
import type { Page } from '@playwright/test';
import { expect, fakeBackend, sheetSettled, test as base } from '@visor/testing/browser.fixture';
import { z } from 'zod';

import {
  calendarBackend,
  type CalendarBackendOptions,
  HOME_CALENDAR,
} from './calendar-backend.fixture';
import { calendarLook } from './calendar-style';
import { fixtureConversation, fixtureEvent, fixtureProjectConversation } from './event.fixture';

type CalendarOptions = CalendarBackendOptions & {
  mobile?: boolean;
  date?: string;
  view?: 'month' | 'week' | 'agenda';
  crons?: boolean;
};

type Backend = Omit<ReturnType<typeof calendarBackend>, 'handleRequest'>;

/**
 * The calendar's browser test: `openCalendar` fakes its backend for the options, lays it out at a
 * phone's 390px or 1280px, and opens it on the date and view asked for.
 */
const test = base.extend<{ openCalendar: (options?: CalendarOptions) => Promise<Backend> }>({
  openCalendar: async ({ page, openFixture }, use) => {
    await use(async (options = {}) => {
      const { handleRequest, ...backend } = calendarBackend(options);
      const search = new URLSearchParams();

      if (options.date) search.set('date', options.date);

      if (options.view) search.set('view', options.view);

      if (options.crons) search.set('crons', '');

      await fakeBackend(page, handleRequest);
      await page.setViewportSize({ width: options.mobile ? 390 : 1280, height: 900 });
      await openFixture(new URL('./Calendar.fixture.tsx', import.meta.url), {
        search: search.size ? `?${search}` : '',
      });
      await expect(page.locator('[aria-label="Calendar view"]')).toBeAttached();

      return backend;
    });
  },
});

const button = (page: Page, text: string) => page.getByRole('button', { name: text, exact: true });

const waitText = (page: Page, text: string) => expect(page.locator('body')).toContainText(text);

const dayPanel = (page: Page) => page.locator('.calendar-content > .calendar-agenda');

const fitsWidth = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

const titleField = (page: Page) => page.locator('.form-modal textarea[name="title"]');

const openDetails = async (page: Page) => {
  await waitText(page, 'Design review');
  await page.locator('.calendar-agenda-item[data-kind="event"]').first().click();
  await expect(titleField(page)).toHaveValue('Design review');
};

// A plain menu's item, or a link picker's row, which stays open once picked.
const choose = (page: Page, text: string) =>
  page.locator('[role^="menuitem"]').filter({ hasText: text }).click();

// Closes the link picker, which stays open to link more: Esc clears its search, then closes it.
const closePicker = async (page: Page) => {
  await page.locator('.picker-search input').fill('');
  await page.keyboard.press('Escape');
  await expect(page.locator('.link-picker-popover')).toHaveCount(0);
};

const linkButton = (page: Page) =>
  page.locator('.item-links button').filter({ hasText: /^\s*Link\s*$/ });

const segmentLabel = (page: Page, view: string) =>
  page.locator('label.segment').filter({ hasText: new RegExp(`^${view}$`) });

const chooseView = (page: Page, view: string) => segmentLabel(page, view).click();

const toggleOption = (page: Page, text: string) =>
  page
    .locator('.calendar-filter-option')
    .filter({ hasText: new RegExp(`^${text}$`) })
    .click();

const filterTrigger = (page: Page) => page.locator('.calendar-filter-trigger');

const searchDate = (page: Page) =>
  page
    .locator('.app-shell')
    .evaluate((shell) =>
      new URL(shell.getAttribute('data-location') ?? '', location.origin).searchParams.get('date'),
    );

test('mobile retries a failed read and keeps the agenda inside the viewport', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ mobile: true, failRead: true });
  await waitText(page, 'Fixture calendar unavailable');
  await button(page, 'Retry calendar').click();
  await waitText(page, 'Design review');
  await expect(page.locator('.calendar-month')).toHaveCount(0);
  expect(await fitsWidth(page)).toBe(true);
  expect(
    await page.evaluate(() => {
      const box = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();

      return (box('.calendar-page')?.bottom ?? 0) >= (box('.calendar-agenda')?.bottom ?? Infinity);
    }),
  ).toBe(true);
  await expect(page.locator('.calendar-header')).not.toContainText('UTC');
  await expect(page.locator('body')).not.toContainText('Agent runs preview');
  await openDetails(page);
});

for (const [date, rows] of [
  ['2027-02-15', 4],
  ['2026-12-15', 5],
  ['2026-11-05', 6],
] as const)
  test(`${rows}-row month fills the workspace with equal date cells`, async ({
    page,
    openCalendar,
  }) => {
    await openCalendar({ date });
    await expect(page.locator('.calendar-month tbody tr')).toHaveCount(rows);
    expect(
      await page.evaluate(() => {
        const box = (selector: string) => {
          const element = document.querySelector(selector);

          if (!element) throw new Error(`No ${selector}.`);

          return element.getBoundingClientRect();
        };

        const cells = Array.from(document.querySelectorAll('.calendar-month-cell'), (node) =>
          node.getBoundingClientRect(),
        );

        const grid = box('.calendar-month');
        const content = box('.calendar-content');
        const agenda = box('.calendar-content > .calendar-agenda');
        const heights = cells.map((cell) => cell.height);
        const widths = cells.map((cell) => cell.width);

        return (
          Math.max(...heights) - Math.min(...heights) < 1 &&
          Math.max(...widths) - Math.min(...widths) < 1 &&
          Math.abs(grid.height - content.height) < 1 &&
          grid.left === content.left &&
          agenda.right === content.right &&
          content.width > innerWidth - 30 &&
          grid.bottom > innerHeight - 15
        );
      }),
    ).toBe(true);
  });

// The rest of the week is in Calendar.test.tsx; this clicks the heading where it shows.
test("the week heading's Sunday cell picks Sunday when clicked with the mouse", async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ view: 'week' });
  await waitText(page, 'Design review');
  await page.locator('.calendar-week td:last-child .calendar-month-cell').click();
  await expect(dayPanel(page).locator('time').first()).toHaveAttribute('datetime', '2030-04-21');
});

test('busy days stay the same size and retain all items in the selected-day panel', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ busy: true });
  // How many more depends on the cell's height, which CalendarMonth.browser.ts checks.
  await expect(page.locator('.calendar-more').first()).toBeAttached();
  expect(
    await page.locator('.calendar-month-cell').evaluateAll((cells) => {
      const heights = cells.map((cell) => cell.getBoundingClientRect().height);

      return Math.max(...heights) - Math.min(...heights) < 1;
    }),
  ).toBe(true);
  await expect(dayPanel(page).locator('.calendar-agenda-item')).toHaveCount(10);
});

test("the day panel gives each title the row's width and its time, calendar and place one line", async ({
  page,
  openCalendar,
}) => {
  await openCalendar();
  await waitText(page, 'Design review');
  await page.evaluate(() => document.fonts.ready);

  const rows = await dayPanel(page)
    .locator('.calendar-agenda-item')
    .evaluateAll((items) =>
      items.map((row) => {
        const title = row.querySelector('strong')?.getBoundingClientRect();
        const meta = row.querySelector('.calendar-item-meta');
        const line = meta && parseFloat(getComputedStyle(meta).fontSize) * 2;

        return {
          time: meta?.firstElementChild?.tagName,
          below: Boolean(title && meta && meta.getBoundingClientRect().top >= title.bottom - 1),
          oneLine: Boolean(line && meta && meta.getBoundingClientRect().height < line),
        };
      }),
    );

  expect(rows.length).toBeGreaterThan(0);
  expect(rows).toEqual(rows.map(() => ({ time: 'TIME', below: true, oneLine: true })));
});

test('view switch stays fixed when the view and date title change', async ({
  page,
  openCalendar,
}) => {
  await openCalendar();
  await waitText(page, 'Design review');

  const viewSwitch = page.locator('[aria-label="Calendar view"]');
  const status = page.locator('.calendar-page > p[role="status"]');

  const bounds = () =>
    viewSwitch.evaluate((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();

      return [x, y, width, height];
    });

  const position = await bounds();

  for (const view of ['Week', 'Agenda', 'Month']) {
    await chooseView(page, view);
    await expect(page.locator('label.segment[data-selected]')).toHaveText(view);
    await expect(status).toHaveCount(0);
    expect(await bounds()).toEqual(position);
  }

  await button(page, 'Next month').click();
  await waitText(page, 'May 2030');
  await expect(status).toHaveCount(0);
  expect(await bounds()).toEqual(position);
});

for (const mobile of [false, true]) {
  test(`the period title opens a ${mobile ? 'sheet' : 'popover'} month to jump to a day and restores focus`, async ({
    page,
    openCalendar,
  }) => {
    const backend = await openCalendar({ mobile, view: 'agenda' });
    const title = page.locator('.calendar-header button[aria-label$=", jump to date"]');

    const jump = async () => {
      await title.focus();
      await page.keyboard.press('Enter');

      if (mobile) await sheetSettled(page);

      // The month opens on the chosen day, ready for arrow keys.
      await expect(page.locator('.calendar [role="grid"]:focus-within')).toBeAttached();
    };

    await waitText(page, 'Design review');
    await expect(title).toHaveAttribute('aria-label', 'Apr 15 to 21, 2030, jump to date');
    await expect(page.locator('[aria-label="Jump to date"]')).toHaveCount(0);
    await jump();
    await expect(page.locator(':focus')).toHaveText('15');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    await expect.poll(() => searchDate(page)).toBe('2030-04-16');
    await expect(page.locator('.calendar [role="grid"]')).toHaveCount(0);
    await expect(title).toBeFocused();
    await jump();
    await page.keyboard.press('PageDown');
    await page.keyboard.press('Enter');
    await expect.poll(() => searchDate(page)).toBe('2030-05-16');
    await waitText(page, 'May 16 to 22, 2030');
    expect(await fitsWidth(page)).toBe(true);
    expect([backend.saved, backend.chats, backend.crons]).toEqual([[], [], []]);
  });

  test(`${mobile ? 'mobile' : 'desktop'} agenda lists each day's items and opens one from the keyboard`, async ({
    page,
    openCalendar,
  }) => {
    await openCalendar({ mobile, view: 'agenda', adjacentEvent: true });
    await waitText(page, 'Single review');
    expect(
      await page
        .locator('.calendar-agenda-day')
        .evaluateAll((days) => days.slice(0, 2).map((day) => day.querySelectorAll('li').length)),
    ).toEqual([3, 1]);
    await expect(page.locator('.calendar-agenda-day[data-empty] .calendar-empty-day')).toHaveCount(
      5,
    );
    await page.locator('.calendar-agenda-item[data-kind="event"]').first().focus();
    await page.keyboard.press('Enter');
    await expect(titleField(page)).toHaveValue('Design review');
    expect(await fitsWidth(page)).toBe(true);
  });

  test(`Today sits above the full date in the ${mobile ? 'mobile agenda' : 'narrow day panel'}`, async ({
    page,
    openCalendar,
  }) => {
    await openCalendar({ mobile });

    if (!mobile) await page.setViewportSize({ width: 800, height: 900 });

    await button(page, 'Today').click();
    await expect(dayPanel(page).locator('h2 > span')).toHaveText('Today');
    expect(
      await dayPanel(page)
        .locator('h2')
        .first()
        .evaluate((heading) => {
          const label = heading.querySelector('span')?.getBoundingClientRect();
          const date = heading.querySelector('time')?.getBoundingClientRect();
          const box = heading.getBoundingClientRect();

          return (
            !!label &&
            !!date &&
            date.top - label.bottom >= 4 &&
            date.left === label.left &&
            date.right <= box.right + 1 &&
            heading.scrollWidth <= heading.clientWidth
          );
        }),
    ).toBe(true);
    expect(await fitsWidth(page)).toBe(true);
  });
}

test('the day panel hides for a full-width month, stays hidden after a reload, and comes back', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ view: 'month' });

  const fullWidth = () =>
    page.evaluate(() => {
      const content = document.querySelector('.calendar-content')?.getBoundingClientRect();
      const grid = document.querySelector('.calendar-month')?.getBoundingClientRect();

      return !!content && !!grid && grid.width >= content.width - 1;
    });

  await expect(dayPanel(page)).toBeAttached();
  await button(page, 'Hide day panel').click();
  await expect(dayPanel(page)).toHaveCount(0);
  expect(await fullWidth()).toBe(true);

  // A day chosen while it's hidden leaves it hidden.
  await page.locator('.calendar-month-cell:not([data-outside-month])').first().click();
  await expect.poll(() => searchDate(page)).toBe('2030-04-01');
  await expect(dayPanel(page)).toHaveCount(0);

  await page.reload();
  await expect(page.locator('[aria-label="Show day panel"]')).toBeAttached();
  await expect(dayPanel(page)).toHaveCount(0);

  await button(page, 'Show day panel').click();
  await expect(dayPanel(page)).toBeAttached();
  expect(await fullWidth()).toBe(false);
});

const usePhone = (page: Page) => page.setViewportSize({ width: 390, height: 844 });

test('phones start the month within 200px of the top bar', async ({ page, openCalendar }) => {
  await openCalendar({ mobile: true, view: 'month' });
  await usePhone(page);
  await waitText(page, 'Design review');
  expect(
    await page.evaluate(() => {
      const month = document.querySelector('.calendar-month')?.getBoundingClientRect();
      const main = document.querySelector('.main-content')?.getBoundingClientRect();

      return (month?.top ?? Infinity) - (main?.top ?? 0);
    }),
  ).toBeLessThanOrEqual(200);
  expect(await fitsWidth(page)).toBe(true);
});

test('the phone agenda shows its first event without scrolling past empty days', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ mobile: true, view: 'agenda', date: '2030-04-09' });
  await usePhone(page);
  await waitText(page, 'Design review');
  await expect(page.locator('.calendar-agenda-day[data-empty]')).toHaveCount(6);
  expect(await page.evaluate(() => scrollY)).toBe(0);
  await expect(page.locator('.calendar-agenda-item').first()).toBeInViewport({ ratio: 1 });
});

// Where the header's controls, the content and its first day's heading sit, to the pixel.
const calendarBoxes = (page: Page) =>
  page.evaluate(() =>
    [
      '.calendar-header',
      '[aria-label="Calendar view"]',
      '.calendar-content',
      '.calendar-month',
      '.calendar-agenda-day h2',
    ].map((selector) => {
      const box = document.querySelector(selector)?.getBoundingClientRect();

      return box && [box.left, box.top].map(Math.round);
    }),
  );

for (const mobile of [false, true])
  test(`${mobile ? 'the phone agenda' : 'the desktop month'} holds bones while the events load, then fills in without moving`, async ({
    page,
    openCalendar,
  }) => {
    const { promise: held, resolve: release } = Promise.withResolvers<void>();

    try {
      await openCalendar({ mobile, date: '2030-04-09', held });
      await expect(page.locator('.calendar-agenda [aria-busy="true"]').first()).toBeAttached();
      // It says nothing is planned only once it knows.
      await expect(page.locator('.calendar-empty, .calendar-empty-day')).toHaveCount(0);

      const loading = await calendarBoxes(page);

      release();
      await waitText(page, 'Design review');
      await expect(page.locator('.calendar-agenda [aria-busy]')).toHaveCount(0);
      expect(await calendarBoxes(page)).toEqual(loading);
    } finally {
      release();
    }
  });

// Every event in the first day's list, to the pixel.
const dayBoxes = (page: Page) =>
  page.evaluate(() =>
    [
      ...(document.querySelector('.calendar-agenda-day')?.querySelectorAll(':scope > ul > li') ??
        []),
    ].map((row) => {
      const { left, top, width, height } = row.getBoundingClientRect();

      return [left, top, width, height].map(Math.round);
    }),
  );

// Row by row, to within a pixel, as a subpixel edge can round either way.
const expectRowsAt = (rows: number[][], expected: number[][]) => {
  expect(rows).toHaveLength(expected.length);
  rows.forEach((row, index) =>
    row.forEach((side, at) =>
      expect(Math.abs(side - (expected[index]?.[at] ?? Number.NaN))).toBeLessThanOrEqual(1),
    ),
  );
};

const firstDayItems = (page: Page) =>
  page.locator('.calendar-agenda-day').first().locator('.calendar-agenda-item');

for (const mobile of [false, true])
  test(`coming back, ${mobile ? 'the phone agenda' : 'the day panel'} holds a bone as tall as each event it listed last time`, async ({
    page,
    openCalendar,
  }) => {
    await openCalendar({ mobile, busy: true });
    await expect(firstDayItems(page).first()).toBeVisible();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    const shown = await dayBoxes(page);
    const { promise: held, resolve: release } = Promise.withResolvers<void>();

    try {
      await openCalendar({ mobile, busy: true, held });
      await expect(page.locator('.calendar-agenda [aria-busy="true"]').first()).toBeAttached();

      const loading = await dayBoxes(page);

      release();
      await expect(firstDayItems(page).first()).toBeVisible();
      await expect(page.locator('.calendar-agenda [aria-busy]')).toHaveCount(0);
      expect(shown.length).toBeGreaterThan(1);
      expectRowsAt(loading, shown);
      expectRowsAt(await dayBoxes(page), loading);
    } finally {
      release();
    }
  });

const AxTreeSchema = z.object({
  nodes: z.array(
    z.object({
      ignored: z.boolean(),
      role: z.object({ value: z.string() }).optional(),
      name: z.object({ value: z.string() }).optional(),
    }),
  ),
});

// What a screen reader would announce in a role, by name, from Chrome's accessibility tree.
const announced = async (page: Page, role: string) => {
  const session = await page.context().newCDPSession(page);

  try {
    return AxTreeSchema.parse(await session.send('Accessibility.getFullAXTree'))
      .nodes.filter((node) => !node.ignored && node.role?.value === role)
      .map((node) => node.name?.value);
  } finally {
    await session.detach();
  }
};

test('phones keep the legend behind a filter that names each kind and calendar', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ mobile: true, view: 'month', home: true });
  await usePhone(page);
  await waitText(page, 'Design review');
  expect(await announced(page, 'list')).not.toContain('Calendar item types');
  await button(page, 'Calendar filter').click();
  await expect.poll(async () => (await announced(page, 'checkbox')).length).toBeGreaterThan(0);
  // Chrome's tree doesn't keep page order, so the names are compared as a set.
  expect((await announced(page, 'checkbox')).toSorted()).toEqual([
    'Agent run',
    'Due todo',
    'Event',
    'Family',
    'Home Assistant',
    'Wakes',
  ]);
});

const shownTitles = (page: Page) =>
  page
    .locator('.calendar-day-title, .calendar-agenda-item strong')
    .evaluateAll((titles) => [...new Set(titles.map((title) => title.textContent))]);

test('a hidden cron and kind leave every view, stay hidden after a reload, and Show all brings them back', async ({
  page,
  openCalendar,
}) => {
  const backend = await openCalendar({ crons: true });

  const expectEveryView = async (shown: boolean) => {
    for (const view of ['Month', 'Week', 'Agenda']) {
      await chooseView(page, view);
      await expect
        .poll(async () => {
          const titles = await shownTitles(page);

          return (
            titles.includes('File forwarded emails in Paperless') &&
            ['Morning briefing', 'Summarize supplied notes'].every(
              (title) => titles.includes(title) === shown,
            )
          );
        })
        .toBe(true);
    }
  };

  await waitText(page, 'Design review');
  await expectEveryView(true);
  await button(page, 'Calendar filter').click();
  await expect(page.locator('.calendar-filter-option').first()).toBeVisible();
  await toggleOption(page, 'Due todo');
  await toggleOption(page, 'Morning briefing');
  await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Calendar filter, 2 hidden');
  await page.keyboard.press('Escape');
  await expectEveryView(false);

  await page.reload();
  await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Calendar filter, 2 hidden');
  await expectEveryView(false);

  await button(page, 'Calendar filter, 2 hidden').click();
  await button(page, 'Show all').click();
  await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Calendar filter');
  await page.keyboard.press('Escape');
  await expectEveryView(true);
  expect([backend.saved, backend.chats, backend.crons]).toEqual([[], [], []]);
});

test('an hourly cron takes one agenda row a day that opens to its 24 times', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ crons: true, view: 'agenda' });

  const rows = page.locator('.calendar-agenda-item').filter({ hasText: 'Paperless' });
  const times = rows.first().locator('xpath=ancestor::li[1]').locator('.calendar-run-times');

  await waitText(page, 'File forwarded emails in Paperless');
  expect(
    await rows.evaluateAll((items) =>
      items.map((row) => [
        row.closest('.calendar-agenda-day')?.getAttribute('aria-label'),
        row.querySelector('.calendar-item-meta')?.textContent,
      ]),
    ),
  ).toEqual(
    Array.from({ length: 7 }, (_, index) => [
      `${['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'][index]}, April ${15 + index}`,
      '12:46 AM · Agent run · Every hour, 24 runs',
    ]),
  );
  await times.locator('button').click();
  await expect(times.locator('button')).toHaveAttribute('aria-expanded', 'true');
  expect(
    await times.locator('time').evaluateAll((elements) => {
      const shown = elements.filter((time) => time.checkVisibility());

      return [shown.length, shown[0]?.textContent, shown.at(-1)?.textContent];
    }),
  ).toEqual([24, '12:46 AM', '11:46 PM']);
  await chooseView(page, 'Month');
  await expect(
    page
      .locator('.calendar-month-cell')
      .filter({ has: page.locator('.calendar-day-number', { hasText: /^16$/ }) })
      .locator('.calendar-day-item'),
  ).toHaveCount(2);
});

// The grid's bottom corner day that has focus: its ring drawn inside it, its corner rounded to fit.
const cornerDay = (page: Page, side: 'Left' | 'Right') =>
  page.evaluate((corner) => {
    const grid = document.querySelector('.calendar-month');
    const cell = document.activeElement;

    if (!grid || !cell) return 'missing';

    const box = grid.getBoundingClientRect();
    const own = cell.getBoundingClientRect();
    const gridStyle = getComputedStyle(grid);
    const style = getComputedStyle(cell);

    const [radius, cellRadius] =
      corner === 'Left'
        ? [gridStyle.borderBottomLeftRadius, style.borderBottomLeftRadius]
        : [gridStyle.borderBottomRightRadius, style.borderBottomRightRadius];

    const edge = corner === 'Left' ? own.left - box.left : box.right - own.right;

    return {
      day: cell.querySelector('.calendar-day-number')?.textContent,
      focused: cell.hasAttribute('data-focus-visible'),
      inside: parseFloat(style.outlineOffset) + parseFloat(style.outlineWidth) <= 0,
      corner: box.bottom - own.bottom < 3 && edge < 3,
      rounded: Math.abs(parseFloat(cellRadius) - (parseFloat(radius) - 1)) < 0.5,
    };
  }, side);

const corner = (day: string) => ({
  day,
  focused: true,
  inside: true,
  corner: true,
  rounded: true,
});

for (const mobile of [false, true])
  test(`${mobile ? 'phone' : 'desktop'} corner days keep their focus ring inside the grid's rounding`, async ({
    page,
    openCalendar,
  }) => {
    // March 2030 ends on a Sunday, so both bottom corners are its own days, 25 and 31.
    await openCalendar({ mobile, view: 'month', date: '2030-03-31' });
    await page.locator('.calendar-month-cell[data-selected]').focus();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => searchDate(page)).toBe('2030-03-31');
    expect(await cornerDay(page, 'Right')).toEqual(corner('31'));

    for (let step = 0; step < 6; step += 1) await page.keyboard.press('ArrowLeft');

    await expect.poll(() => searchDate(page)).toBe('2030-03-25');
    expect(await cornerDay(page, 'Left')).toEqual(corner('25'));
  });

test('the filter lists each Home Assistant calendar in its own color and icon, hides just one, and keeps both after a reload', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ home: true, birthdays: true, date: '2030-04-16' });

  const family = calendarLook(HOME_CALENDAR, (color) => color).color;

  const chips = () =>
    page.locator('.calendar-day-item').evaluateAll((items) =>
      Object.fromEntries(
        items
          .filter((chip) =>
            ['Dentist', "Sam's birthday"].includes(
              chip.querySelector('.calendar-day-title')?.textContent ?? '',
            ),
          )
          .map((chip) => [
            chip.querySelector('.calendar-day-title')?.textContent,
            [
              chip instanceof HTMLElement ? chip.style.getPropertyValue('--calendar-kind') : '',
              chip
                .querySelector('svg')
                ?.getAttribute('class')
                ?.split(' ')
                .find((name) => name.startsWith('lucide-')),
            ],
          ]),
      ),
    );

  // All-day first, as the month lists them.
  const shownChips = {
    "Sam's birthday": ['var(--green)', 'lucide-cake'],
    Dentist: [family, 'lucide-users'],
  };

  await expect.poll(chips).toEqual(shownChips);
  // The chosen day's panel shows the calendar's own icon, in its color.
  expect(
    await dayPanel(page)
      .locator('.calendar-agenda-item[data-kind="home"]')
      .evaluateAll((items) =>
        items.map((item) => [
          item.querySelector('strong')?.textContent,
          item
            .querySelector('.calendar-item-symbol svg')
            ?.getAttribute('class')
            ?.split(' ')
            .find((name) => name.startsWith('lucide-')),
        ]),
      ),
  ).toEqual([
    ["Sam's birthday", 'lucide-cake'],
    ['Dentist', 'lucide-users'],
  ]);

  await button(page, 'Calendar filter').click();
  await expect(page.locator('.calendar-filter-source')).toBeVisible();
  expect(
    await page
      .locator(
        '.calendar-filter-group[aria-label="Home Assistant calendars"] .calendar-filter-option',
      )
      .evaluateAll((options) =>
        options.map((option) => [
          option.textContent,
          option instanceof HTMLElement ? option.style.getPropertyValue('--calendar-kind') : '',
          option
            .querySelector('svg:not(.settings-check-indicator svg)')
            ?.getAttribute('class')
            ?.split(' ')
            .find((name) => name.startsWith('lucide-')),
        ]),
      ),
  ).toEqual([
    ['Family', family, 'lucide-users'],
    ['Birthdays', 'var(--green)', 'lucide-cake'],
  ]);
  await toggleOption(page, 'Birthdays');
  await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Calendar filter, 1 hidden');
  await expect(page.locator('.calendar-filter-source input').first()).toHaveJSProperty(
    'indeterminate',
    true,
  );
  await page.keyboard.press('Escape');

  const familyOnly = { Dentist: shownChips.Dentist };

  await expect.poll(chips).toEqual(familyOnly);
  await page.reload();
  await expect(filterTrigger(page)).toBeAttached();
  await expect.poll(chips).toEqual(familyOnly);
  await expect(filterTrigger(page)).toHaveAttribute('aria-label', 'Calendar filter, 1 hidden');
});

test("week columns show another calendar's own icon, as month chips do", async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ home: true, view: 'week', date: '2030-04-16' });
  await waitText(page, 'Dentist');
  expect(
    await page
      .locator('.calendar-week-columns .calendar-agenda-item[data-kind="home"]')
      .filter({ hasText: 'Dentist' })
      .evaluate((block) => {
        const symbol = block.querySelector('.calendar-item-symbol');

        return [
          symbol?.checkVisibility(),
          symbol
            ?.querySelector('svg')
            ?.getAttribute('class')
            ?.split(' ')
            .find((name) => name.startsWith('lucide-')),
          getComputedStyle(block, '::before').display,
        ];
      }),
  ).toEqual([true, 'lucide-users', 'none']);
});

test('desktop agenda fills the available width and scrolls its dated groups', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ view: 'agenda', busy: true });
  await waitText(page, 'Design review');
  expect(
    await dayPanel(page).evaluate(
      (agenda) =>
        agenda.getBoundingClientRect().width > innerWidth - 30 &&
        agenda.scrollHeight > agenda.clientHeight &&
        getComputedStyle(agenda).overflowY === 'auto',
    ),
  ).toBe(true);
  await expect(page.locator('.calendar-agenda-day')).toHaveCount(7);
});

const segment = (page: Page, label: string, type: string) =>
  page
    .locator('.property-editor .field')
    .filter({ has: page.locator('.react-aria-Label', { hasText: new RegExp(`^${label}$`) }) })
    .locator(`[role="spinbutton"][data-type="${type}"]`);

const openWhen = async (page: Page) => {
  if (await page.locator('.property-editor').count()) return;

  await page.locator('[aria-label^="When:"]').click();
  await expect(page.locator('.property-editor')).toBeAttached();
};

const nudge = async (page: Page, label: string, type: string, key: 'ArrowUp' | 'ArrowDown') => {
  await openWhen(page);
  await segment(page, label, type).focus();
  await page.keyboard.press(key);
};

const saveButton = (page: Page) =>
  page.locator('.form-modal').getByRole('button', { name: 'Save', exact: true });

test('moving an event keeps its length, and an end before the start is flagged beside it', async ({
  page,
  openCalendar,
}) => {
  const backend = await openCalendar();

  await openDetails(page);
  await nudge(page, 'Starts', 'day', 'ArrowUp');
  await expect(segment(page, 'Ends', 'day')).toHaveText('16');
  await nudge(page, 'Ends', 'hour', 'ArrowDown');
  await nudge(page, 'Ends', 'hour', 'ArrowDown');
  await waitText(page, 'Ends before it starts.');
  await expect(saveButton(page)).toBeDisabled();
  await nudge(page, 'Ends', 'hour', 'ArrowUp');
  await nudge(page, 'Ends', 'hour', 'ArrowUp');
  await page.keyboard.press('Escape');
  await saveButton(page).click();
  await expect.poll(() => backend.saved.length).toBe(1);
  expect(backend.saved[0]).toMatchObject({
    time: { kind: 'timed', start: '2030-04-16T09:00:00.000Z', end: '2030-04-16T10:00:00.000Z' },
  });
});

const linkChips = (page: Page) => page.locator('.item-links .link-chip');

test('the event dialog links a todo by searching for it', async ({ page, openCalendar }) => {
  const backend = await openCalendar();

  await openDetails(page);
  await linkButton(page).click();
  await expect(page.locator('.picker-search input')).toBeFocused();
  await page.keyboard.insertText('supplied');
  await choose(page, 'Summarize supplied notes');
  await expect(linkChips(page).filter({ hasText: 'Summarize supplied notes' })).toHaveCount(1);
  await closePicker(page);
  await saveButton(page).click();
  await expect.poll(() => backend.saved.length).toBe(1);
  expect(backend.saved[0]).toMatchObject({
    links: { todoIds: ['todo-12345678-1234-4234-8234-123456789abc'] },
  });
});

// The rest of the form is in Calendar.test.tsx; this is the link picker in the phone's bottom sheet.
test('on a phone, new event links, removes and relinks a chat from its sheet, and closes once saved', async ({
  page,
  openCalendar,
}) => {
  const backend = await openCalendar({ mobile: true });
  const remove = page.locator('button[aria-label="Remove link to Project notes"]');

  await button(page, 'New event').click();
  await expect(page.locator('textarea[name="title"]')).toBeAttached();
  expect(
    await page
      .locator('.form-modal [role="group"]')
      .evaluateAll((groups) => groups.map((group) => group.getAttribute('aria-label'))),
  ).toEqual(['Event details', 'Linked to this event']);
  await page.locator('textarea[name="title"]').fill('Created review');
  await linkButton(page).click();
  await sheetSettled(page);
  await page.locator('input[placeholder="Search todos and chats"]').fill('Project notes');
  await choose(page, 'Project notes');
  await expect(remove).toBeAttached();
  // The sheet stays up to link more, until its close button.
  await button(page, 'Close link a todo or chat').click();
  await remove.click();
  await expect(linkChips(page)).toHaveCount(0);
  await linkButton(page).click();
  await sheetSettled(page);
  await choose(page, 'Project notes');
  await button(page, 'Close link a todo or chat').click();
  await button(page, 'Add event').click();
  await expect(page.locator('.form-modal')).toHaveCount(0);
  expect(backend.saved).toHaveLength(1);
  expect(backend.saved[0]).toMatchObject({
    title: 'Created review',
    links: { conversationKeys: [fixtureProjectConversation.key] },
  });
  expect(backend.chats).toEqual([]);
  expect(backend.crons).toEqual([]);
});

const scheduleSwitch = (page: Page) =>
  page.locator('label.switch').filter({ hasText: 'Run on this schedule' });

for (const recurring of [false, true])
  test(`explicit ${recurring ? 'recurring' : 'one-off'} scheduling preserves event context and starts off`, async ({
    page,
    openCalendar,
  }) => {
    const backend = await openCalendar();
    const prompt = page.locator('.cron-editor .cm-content');
    const save = button(page, 'Save schedule');

    await openDetails(page);
    await button(page, 'More ways to do it').click();
    await expect(page.locator('[role="menu"]:focus-within')).toBeAttached();
    await choose(page, 'Do on a schedule');
    await waitText(page, 'Context for each run');
    await expect(page.locator('.cron-editor .cm-content[contenteditable="true"]')).toBeAttached();
    await expect(page.locator('.cron-editor input').first()).toBeFocused();
    await prompt.focus();
    await expect(prompt).toBeFocused();
    await page.keyboard.insertText('Summarize the event context.');
    await expect(scheduleSwitch(page).locator('input')).not.toBeChecked();

    if (recurring) {
      await chooseView(page, 'Daily');
      await scheduleSwitch(page).click();
      await waitText(page, 'Next runs');
    }

    await expect(save).toBeEnabled();
    await save.click();
    await expect.poll(() => backend.crons.length).toBe(1);
    // The schedule's form sits inside the event's in React; only the schedule saves.
    expect(backend.saved).toEqual([]);
    expect(backend.crons[0]).toMatchObject({
      enabled: recurring,
      context: { eventIds: [fixtureEvent.id], conversationKeys: [fixtureConversation.key] },
      timeZone: 'UTC',
      schedule: recurring
        ? { kind: 'weekly', days: [1, 2, 3, 4, 5], times: ['09:00'] }
        : { kind: 'once', at: expect.any(String) },
    });
    expect(backend.chats).toEqual([]);
  });

test('phones show the agenda for a week view, and a month of dots that lists the chosen day', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ mobile: true, view: 'week' });
  await waitText(page, 'Design review');
  expect(
    await page
      .locator('[aria-label="Calendar view"] label.segment')
      .evaluateAll((labels) =>
        labels.map((label) => [label.textContent, label.hasAttribute('data-selected')]),
      ),
  ).toEqual([
    ['Agenda', true],
    ['Month', false],
  ]);
  await expect(page.locator('.calendar-agenda-day')).toHaveCount(7);
  await chooseView(page, 'Month');
  await expect(page.locator('.calendar-month')).toBeAttached();
  // The chosen day lists its items below the month, which marks them as dots.
  await expect(page.locator('.calendar-agenda-day')).toHaveCount(1);
  await expect(
    page.locator('.calendar-month-cell[data-selected] .calendar-day-item:not([data-overflow])'),
  ).toHaveCount(3);
  await page.locator('.calendar-month-cell').filter({ hasText: /^16/ }).click();
  await expect.poll(() => searchDate(page)).toBe('2030-04-16');
  await waitText(page, 'Nothing scheduled.');
});

test('Home Assistant events show in the month without the event rail', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ home: true, date: '2030-04-16' });
  await waitText(page, 'Dentist');

  const dentist = page
    .locator('.calendar-day-item[data-kind="home"]')
    .filter({ hasText: 'Dentist' });

  await expect(dentist).toHaveCSS('border-left-width', '0px');
  await expect(dentist).toHaveCSS('box-shadow', 'none');
});

test('phones mark Home Assistant days with a dot in the month', async ({ page, openCalendar }) => {
  await openCalendar({ home: true, mobile: true, view: 'month', date: '2030-04-16' });
  await waitText(page, 'Dentist');

  const dot = page.locator('.calendar-day-item[data-kind="home"]').first();

  await expect(dot).toHaveCSS('width', '6px');
  await expect(dot).not.toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await fitsWidth(page)).toBe(true);
});

test('with Vim on, Ctrl+L goes from the grid to the day panel, whose events j, k and Enter step through and open', async ({
  page,
  openCalendar,
}) => {
  await openCalendar({ busy: true });
  await waitText(page, 'Busy review 1');
  await page.evaluate('window.vimMode(true)');
  await page.locator('.calendar-header button').first().focus();
  await page.keyboard.press('Control+j');
  await expect(page.locator('.calendar-month:focus-within')).toBeAttached();
  await page.keyboard.press('Control+l');

  const item = dayPanel(page).locator('.calendar-agenda-item:focus-within');

  await expect(item).toBeAttached();

  const focused = item.locator('strong');
  const first = (await focused.textContent()) ?? '';
  const items = await dayPanel(page).locator('.calendar-agenda-item strong').allTextContents();

  await page.keyboard.press('j');
  await expect(focused).toHaveText(items[items.indexOf(first) + 1] ?? '');
  await page.keyboard.press('k');
  await expect(focused).toHaveText(first);
  await page.keyboard.press('Control+h');
  await expect(page.locator('.calendar-month:focus-within')).toBeAttached();
  // Back in the day panel, focus is where it was.
  await page.keyboard.press('Control+l');
  await expect(focused).toHaveText(first);
  // Enter opens the event, which names it in the address.
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-location]')).toHaveAttribute('data-location', /event/);
});
