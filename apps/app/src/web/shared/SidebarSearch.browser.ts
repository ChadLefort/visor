import type { CDPSession, Page } from '@playwright/test';
import { animationsDone, expect, test } from '@visor/testing/browser.fixture';

// Stays in Chrome: it proves touch, iOS focus and sheets on a phone, and where the field opens.

test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

const IOS =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

// Taps once drawers and popovers have stopped moving, so the touch lands on the control, not the
// overlay. A sheet slides in by scrolling, which no animation shows, and its content stays inert
// until it's in; a tap before then makes Playwright scroll the sheet itself, which dismisses it.
const touch = async (page: Page, selector: string) => {
  const target = page.locator(selector);

  await expect
    .poll(() =>
      target.evaluate((element) => {
        const { top, bottom } = element.getBoundingClientRect();

        return (
          !element.closest('[data-entering], [inert]') &&
          top >= 0 &&
          bottom <= window.innerHeight &&
          !document.getAnimations().some((animation) => animation.playState === 'running')
        );
      }),
    )
    .toBe(true);
  await target.tap();
};

const search = (page: Page) => page.locator('input[type=search]');

const ticketResults = (page: Page) =>
  expect(page.locator('.global-chat-results .ticket-summary')).toHaveText([
    'Repair sidebar touch search',
  ]);

// The iOS override lasts as long as its DevTools session, which each test lets go when it ends.
let session: CDPSession | undefined;

test.afterEach(async () => {
  await session?.detach();
  session = undefined;
});

const openSidebar = async (
  page: Page,
  openFixture: (entry: URL) => Promise<void>,
  ios: boolean,
) => {
  if (ios) {
    // Exercise React Aria's iOS modal focus handling as well as Chromium's default touch path.
    // Through DevTools, as Playwright's own option leaves the platform as it was.
    session = await page.context().newCDPSession(page);

    await session.send('Emulation.setUserAgentOverride', { userAgent: IOS, platform: 'iPhone' });
  }

  await openFixture(new URL('./SidebarSearch.fixture.tsx', import.meta.url));
  await touch(page, '.mobile-sheet-trigger');
};

const filterTickets = async (page: Page) => {
  await touch(page, '.conversation-filter-trigger');
  await touch(page, '[role="menuitemcheckbox"][data-key="tickets"]');
};

for (const ios of [false, true]) {
  test(`touch expands sidebar search, focuses the input and matches ticket keys or bare numbers (iOS: ${ios})`, async ({
    page,
    openFixture,
  }) => {
    await openSidebar(page, openFixture, ios);
    await touch(page, '.conversation-search-trigger');
    await expect(search(page)).toBeFocused();
    expect((await page.locator('.conversation-search-trigger').boundingBox())?.height).toBe(44);
    await page.keyboard.insertText('PROJ-5327');
    await ticketResults(page);
    await touch(page, '[aria-label="Clear search"]');
    await expect(search(page)).toBeFocused();
    await page.keyboard.insertText('5327');
    await ticketResults(page);
    await filterTickets(page);
    await ticketResults(page);
    // A choice leaves the sheet open for more, so it closes on its own button.
    await touch(page, '[aria-label="Close filter conversations"]');
    await expect(search(page)).toHaveValue('5327');
    await touch(page, '[aria-label="Clear filters"]');
    await ticketResults(page);
    await expect(search(page)).toHaveValue('5327');
    await filterTickets(page);
    await touch(page, '[aria-label="Close filter conversations"]');
    await touch(page, '[aria-label="Clear search"]');
    await expect(search(page)).toBeFocused();
    await expect(page.locator('.conversation-filter-trigger')).toHaveAttribute(
      'aria-label',
      'Filter conversations: Tickets',
    );
    await expect(search(page)).toHaveValue('');

    await touch(page, '.conversation-search-trigger');
    await expect(search(page)).toHaveCount(0);
    await touch(page, '.conversation-search-trigger');
    await expect(search(page)).toBeFocused();
  });
}

const edges = (page: Page) =>
  page.evaluate(() => {
    const left = (selector: string) =>
      document.querySelector(selector)?.getBoundingClientRect().left;

    const row = document.querySelector('.sidebar-search')?.getBoundingClientRect();
    const filter = document.querySelector('.conversation-filter-trigger')?.getBoundingClientRect();

    return {
      trigger: left('.conversation-search-trigger') ?? NaN,
      field: left('.search-field'),
      gapToEnd: (row?.right ?? NaN) - (filter?.right ?? NaN),
    };
  });

test('keeps search on the right, with its field opening to the left of the button', async ({
  page,
  openFixture,
}) => {
  await openSidebar(page, openFixture, false);

  // The sidebar slides in as it opens, so the first reading waits for it to have finished.
  await expect(page.locator('.side-sheet:not([data-entering])')).toBeVisible();
  await animationsDone(page.locator('.side-sheet-overlay'));

  const closed = await edges(page);

  expect(closed.gapToEnd).toBe(0);
  await touch(page, '.conversation-search-trigger');
  await expect(search(page)).toBeFocused();
  await animationsDone(page.locator('.sidebar-search'));

  const open = await edges(page);

  expect(open.trigger).toBe(closed.trigger);
  expect(open.field).toBeLessThan(open.trigger);
});
