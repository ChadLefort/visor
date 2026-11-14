import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { calendarsFixture } from './fixtures.test-utils';
import { expectSectionStill, openHeldSection, rememberCounts } from './settings-layout.fixture';

const trackOutline = (page: Page) =>
  page.evaluate(() => {
    const track = document.activeElement?.closest('.switch')?.querySelector('.switch-track');

    if (!track) return 'no switch has focus';

    const style = getComputedStyle(track);

    return style.outlineStyle === 'none'
      ? 'none'
      : [style.outlineWidth, style.outlineStyle, style.outlineOffset].join(' ');
  });

// What the section lists and saves is in CalendarSettings.test.tsx; this is only how focus looks.
test('rings a switch’s track for keyboard focus, not for a click', async ({
  page,
  openFixture,
}) => {
  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/calendar/calendars'
      ? Response.json(calendarsFixture)
      : undefined,
  );
  await openFixture(new URL('./CalendarSettings.fixture.tsx', import.meta.url));
  await expect(page.locator('.calendar-settings-group').first()).toBeAttached();

  const switchFocused = page.locator('.switch:focus-within');

  for (let tabs = 0; tabs < 20 && !(await switchFocused.count()); tabs++)
    await page.keyboard.press('Tab');

  expect(await trackOutline(page)).toBe('2px solid -2px');

  await page.locator('.switch-track').nth(1).click();
  await expect(page.locator('.switch input').nth(1)).toBeFocused();
  expect(await trackOutline(page)).toBe('none');
});

for (const width of [1440, 390])
  test(`the calendars load into a bone each, grouped by source, without a shift at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    await rememberCounts(page, {
      'calendars:pi': 1,
      'calendars:home-assistant': 1,
      'calendars:google': 2,
    });

    const release = await openHeldSection(
      page,
      openFixture,
      'calendars',
      (request) =>
        new URL(request.url).pathname === '/api/calendar/calendars'
          ? Response.json({ ...calendarsFixture, errors: [] })
          : undefined,
      { width },
    );

    const rows = page.locator('.calendar-settings-group li');

    await expect(rows).toHaveCount(4);
    await expectSectionStill(page, release, [
      '.calendar-settings-group',
      '.calendar-settings-group li',
      '.select-trigger',
    ]);
    await expect(rows.filter({ hasText: 'Cave' })).toHaveCount(1);
  });
