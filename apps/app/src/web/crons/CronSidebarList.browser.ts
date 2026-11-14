import { expect, test } from '@visor/testing/browser.fixture';

// What the rows show and where they go is in CronSidebarList.test.tsx; this is only how they fit.
for (const density of ['comfortable', 'compact'])
  test(`keeps each Bot conversation's metadata and title readable (${density})`, async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./CronSidebarList.fixture.tsx', import.meta.url), {
      search: `?density=${density}`,
    });
    await expect(page.locator('.chat-item')).toHaveCount(6);
    expect(
      await page
        .locator('.sidebar-route-content .chat-item')
        .evaluateAll((rows) =>
          rows.every(
            (row) =>
              (row.querySelector('.mono')?.getBoundingClientRect().width ?? 0) > 0 &&
              (row.querySelector('.ticket-summary')?.getBoundingClientRect().width ?? 0) > 50,
          ),
        ),
    ).toBe(true);
    expect(
      await page
        .locator('.sidebar-priority .chat-item .ticket-summary')
        .evaluateAll((rows) => rows.every((row) => row.getBoundingClientRect().width > 50)),
    ).toBe(true);
  });
