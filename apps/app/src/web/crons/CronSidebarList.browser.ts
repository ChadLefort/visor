import { expect, test } from '@visor/testing/browser/browser.fixture';

for (const density of ['comfortable', 'compact']) {
  test(`keeps each Bot conversation's metadata and title readable (${density})`, async ({
    page,
    openFixture,
  }) => {
    await openFixture(new URL('./CronSidebarList.fixture.tsx', import.meta.url), {
      search: `?density=${density}`,
    });
    await expect(page.locator('.ticket-item')).toHaveCount(7);
    expect(
      await page
        .locator('.sidebar-route-content .ticket-item')
        .evaluateAll((rows) =>
          rows.every(
            (row) =>
              (row.querySelector('.ticket-summary')?.getBoundingClientRect().width ?? 0) > 50,
          ),
        ),
    ).toBe(true);
    expect(
      await page
        .locator('.sidebar-priority .ticket-item .ticket-summary')
        .evaluateAll((rows) => rows.every((row) => row.getBoundingClientRect().width > 50)),
    ).toBe(true);
  });
}
