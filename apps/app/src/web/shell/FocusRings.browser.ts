import type { Locator, Page } from '@playwright/test';
import { fakeBackend } from '@visor/testing/browser.fixture';

import { calendarBackend } from '@/web/calendar/calendar-backend.fixture';
import { homeBackend } from '@/web/home/home-backend.fixture';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { memoryOverview } from '@/web/settings/memory/memory.fixture';
import { openSettings } from '@/web/settings/settings-layout.fixture';

import { expect, test } from './sidebar-routes-page.fixture';

// In Chrome: an outline follows its element's corners, so this reads the corners and outline each
// keyboard-focused thing actually draws, links and the rail's logo among them.

// Fixture pages leave out the app's Tailwind sheet, which draws React Aria's ring, so take it from there.
const addAppRing = async (page: Page) => {
  const sheet = await Bun.file(new URL('../assets/styles/tailwind.css', import.meta.url)).text();
  const ring = /\[data-focus-visible\] \{[^}]+\}/.exec(sheet)?.[0];

  if (!ring) throw new Error('tailwind.css has no [data-focus-visible] ring.');

  await page.addStyleTag({ content: ring });
};

/** The corners and outline `ringed` draws. */
const ringOf = (ringed: Locator) =>
  ringed.evaluate((element) => {
    const style = getComputedStyle(element);

    return {
      radius: Number.parseFloat(style.borderTopLeftRadius),
      bottomRadius: Number.parseFloat(style.borderBottomLeftRadius),
      outline: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
      offset: style.outlineOffset,
    };
  });

/** Tabs until `target` has focus, then reads the ring `ringed` draws: by default, the target's. */
const tabbedRing = async (page: Page, target: Locator, ringed = target) => {
  for (let presses = 0; presses < 80; presses++) {
    await page.keyboard.press('Tab');

    if (await target.evaluate((element) => element === document.activeElement)) break;
  }

  await expect(target).toBeFocused();

  return ringOf(ringed);
};

const expectRounded = (ring: Awaited<ReturnType<typeof ringOf>>) => {
  expect(ring.radius).toBeGreaterThan(0);
  expect(ring.outline).toBe('solid');
  expect(ring.width).toBeGreaterThan(0);
};

test('every keyboard focus ring has rounded corners', async ({
  page,
  openFixture,
  openSidebar,
}) => {
  await openSidebar('', { width: 1280, height: 900 });
  await addAppRing(page);

  const rail = page.locator('.sidebar-rail');

  expectRounded(await tabbedRing(page, rail.getByRole('link', { name: 'Visor home' })));
  expectRounded(await tabbedRing(page, rail.getByRole('button', { name: 'Chats' })));

  await openSettings(page, openFixture, '/settings/memory', (request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/settings')
      return Response.json({ ...settingsFixture, restartRequired: false });

    if (pathname === '/api/memory/overview') return Response.json(memoryOverview());

    if (pathname === '/api/models/available') return Response.json({ models: [] });

    return undefined;
  });
  await expect(page.locator('.memory-review-chats a').first()).toBeVisible();
  await addAppRing(page);
  // The app's root marks Tab navigation (useTabFocus), which a text field needs to ring; only Tab
  // moves focus from here.
  await page.evaluate(() => document.documentElement.toggleAttribute('data-tab-focus', true));

  const search = page.getByRole('searchbox', { name: 'Search settings' });

  // The search field rings as a whole, around its icon and its input.
  expectRounded(await tabbedRing(page, search, page.locator('.search-field')));

  // A row is a link in a list item, yet keeps its ring inside, not outside as running text's.
  const row = await tabbedRing(page, page.locator('.settings-rows a').first());

  expectRounded(row);
  expect(row.offset).toBe('-2px');
  expectRounded(await tabbedRing(page, page.locator('.memory-review-chats a').first()));
});

test('a calendar day, a ringed search strip and a card link on Home round their rings too', async ({
  page,
  openFixture,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await fakeBackend(page, calendarBackend().handleRequest);
  await openFixture(new URL('../calendar/Calendar.fixture.tsx', import.meta.url), {
    search: '?view=month',
  });

  // A day has no corners of its own, so only base.css rounds its ring.
  await expect(page.locator('.calendar-month-cell').first()).toBeVisible();

  for (let presses = 0; presses < 40; presses++) {
    await page.keyboard.press('Tab');

    if (await page.evaluate(() => document.activeElement?.matches('.calendar-month-cell'))) break;
  }

  expectRounded(await ringOf(page.locator('.calendar-month-cell:focus')));

  await openFixture(new URL('../panels/ChoiceMenus.fixture.tsx', import.meta.url));
  await page.getByRole('button', { name: 'Assignee: Unassigned. Change assignee' }).focus();
  await page.keyboard.press('Enter');

  // Opened from the keyboard, the popover focuses its field, which React Aria marks focus-visible,
  // but without Tab it shows no ring and keeps its own square corners.
  const strip = page.locator('.run-actions-popover .picker-search');
  const field = strip.locator('input');

  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute('data-focus-visible');
  expect((await ringOf(field)).radius).toBe(0);

  // The fixture has no app root to mark Tab navigation, which the strip needs to ring. It rings
  // as one, and its square bottom corners round with it.
  await page.evaluate(() => document.documentElement.toggleAttribute('data-tab-focus', true));

  const ring = await ringOf(strip);

  expectRounded(ring);
  expect(ring.bottomRadius).toBeGreaterThan(0);

  await page.keyboard.press('Escape');
  await fakeBackend(page, homeBackend().handleRequest);
  await openFixture(new URL('../home/Home.fixture.tsx', import.meta.url));
  await expect(page.locator('.home-card')).toHaveCount(3);

  // Its box is just its words, so the ring sits outside them.
  const link = await tabbedRing(page, page.getByRole('link', { name: 'Calendar' }));

  expectRounded(link);
  expect(link.offset).toBe('2px');
});
