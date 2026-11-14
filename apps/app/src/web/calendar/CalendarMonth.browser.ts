// In a real browser: how many chips a month cell shows depends on how tall the cell is.
import type { Page } from '@playwright/test';
import { expect, fakeBackend, type OpenFixture, test } from '@visor/testing/browser.fixture';

import { calendarBackend } from './calendar-backend.fixture';

test.use({ timezoneId: 'UTC' });

// The busiest cell's chips: how many there are, how many show, whether those that show sit whole
// inside the cell and the first hidden one doesn't, and what its "more" says.
const busiestDay = (page: Page) =>
  page.evaluate(() => {
    const cell = [...document.querySelectorAll('.calendar-month-cell')].sort(
      (a, b) =>
        b.querySelectorAll('.calendar-day-item').length -
        a.querySelectorAll('.calendar-day-item').length,
    )[0];

    const list = cell?.querySelector('.calendar-day-items');

    if (!cell || !list) return undefined;

    const box = list.getBoundingClientRect();
    const chips = [...list.querySelectorAll('.calendar-day-item')];
    const shown = chips.filter((chip) => !chip.hasAttribute('data-overflow'));
    const inside = (chip: Element) => chip.getBoundingClientRect().bottom <= box.bottom + 0.5;
    const hidden = chips[shown.length];

    return {
      total: chips.length,
      shown: shown.length,
      shownFit: shown.every(inside),
      nextWouldFit: hidden ? inside(hidden) : false,
      hiddenSeen: chips
        .slice(shown.length)
        .some((chip) => chip.checkVisibility({ visibilityProperty: true })),
      more: cell.querySelector('.calendar-more')?.textContent ?? null,
    };
  });

const open = async (page: Page, openFixture: OpenFixture) => {
  await fakeBackend(page, calendarBackend({ busy: true }).handleRequest);
  await openFixture(new URL('./Calendar.fixture.tsx', import.meta.url), { search: '?view=month' });
  await expect(page.locator('.calendar-day-item:not([data-overflow])').first()).toBeVisible();
};

const expectFitted = async (page: Page) => {
  const day = await busiestDay(page);

  expect(day).toMatchObject({ shownFit: true, nextWouldFit: false, hiddenSeen: false });
  expect(day?.more).toBe(day && day.total > day.shown ? `+${day.total - day.shown} more` : null);

  return day?.shown ?? 0;
};

test('a busy day shows as many events as its cell has room for, and counts the rest', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1280, height: 1100 });
  await open(page, openFixture);

  await expect.poll(async () => (await busiestDay(page))?.shown).toBeGreaterThan(2);

  const tall = await expectFitted(page);

  await page.setViewportSize({ width: 1280, height: 700 });
  await expect.poll(async () => (await busiestDay(page))?.shown).toBeLessThan(tall);

  const short = await expectFitted(page);

  expect(short).toBeGreaterThanOrEqual(1);

  await page.setViewportSize({ width: 1280, height: 1600 });
  await expect.poll(async () => (await busiestDay(page))?.shown).toBeGreaterThan(tall);
  await expectFitted(page);
});

test('a day with room for every event says nothing more', async ({ page, openFixture }) => {
  await page.setViewportSize({ width: 1280, height: 1800 });
  await open(page, openFixture);

  await expect.poll(async () => (await busiestDay(page))?.more).toBeNull();

  const day = await busiestDay(page);

  expect(day?.shown).toBe(day?.total);
  expect(day?.shownFit).toBe(true);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('a day shows as many dots as fit across its cell, the rest unseen', async ({
    page,
    openFixture,
  }) => {
    await open(page, openFixture);

    const dots = await page.evaluate(() => {
      const list = [...document.querySelectorAll('.calendar-day-items')].sort(
        (a, b) => b.children.length - a.children.length,
      )[0];

      if (!list) return undefined;

      const box = list.getBoundingClientRect();
      const shown = [...list.children].filter((dot) => !dot.hasAttribute('data-overflow'));

      return {
        shown: shown.length,
        inside: shown.every((dot) => {
          const { left, right } = dot.getBoundingClientRect();

          return left >= box.left - 0.5 && right <= box.right + 0.5;
        }),
      };
    });

    expect(dots?.shown).toBeGreaterThan(2);
    expect(dots?.inside).toBe(true);
  });
});

for (const width of [800, 1000, 1280])
  test(`a reminder mark gives way to an event's title in a month ${width}px wide`, async ({
    page,
    openFixture,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await fakeBackend(page, calendarBackend({ reminder: '30m' }).handleRequest);
    await openFixture(new URL('./Calendar.fixture.tsx', import.meta.url), {
      search: '?view=month',
    });

    const chip = page.locator('.calendar-day-item', { hasText: 'Design review' });

    await expect(chip.locator('.calendar-reminder')).toBeAttached();
    await page.evaluate(() => document.fonts.ready.then(() => undefined));

    // The title keeps room for a few letters, and nothing spills past the chip's end.
    const [title, fits] = await Promise.all([
      chip
        .locator('.calendar-day-title')
        .evaluate((element) => element.getBoundingClientRect().width),
      chip.evaluate((element) => element.scrollWidth <= element.clientWidth),
    ]);

    expect(title).toBeGreaterThanOrEqual(24);
    expect(fits).toBe(true);
  });
