import type { Locator, Page } from '@playwright/test';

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

/** Tabs until `target` has focus, then reads the ring `ringed` draws: by default, the target's. */
const tabbedRing = async (page: Page, target: Locator, ringed = target) => {
  for (let presses = 0; presses < 80; presses++) {
    await page.keyboard.press('Tab');

    if (await target.evaluate((element) => element === document.activeElement)) break;
  }

  await expect(target).toBeFocused();

  return ringed.evaluate((element) => {
    const style = getComputedStyle(element);

    return {
      radius: Number.parseFloat(style.borderTopLeftRadius),
      outline: style.outlineStyle,
      width: Number.parseFloat(style.outlineWidth),
    };
  });
};

const expectRounded = (ring: Awaited<ReturnType<typeof tabbedRing>>) => {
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
  expectRounded(await tabbedRing(page, page.locator('.settings-rows a').first()));
  expectRounded(await tabbedRing(page, page.locator('.memory-review-chats a').first()));
});
