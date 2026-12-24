import { animationsDone, keepScreen } from '@visor/testing/browser/browser.fixture';

import { expect, openNavigation, sidebarRoot, test } from '~/web/shell/sidebar-routes-page.fixture';

// Row heights need layout at desktop and phone widths; the rest is in Archive.test.tsx.
for (const width of [1100, 390]) {
  test(`keeps archived and snoozed rows, with their trailing buttons, as tall as other rows at ${width}px`, async ({
    page,
    openSidebar,
  }) => {
    await openSidebar('?archived', { width });
    await openNavigation(page);

    const root = sidebarRoot(page);

    await root.locator('.ticket-heading-toggle', { hasText: 'Archived' }).click();
    await expect(root.locator('[aria-label="Unarchive Archived run"]')).toBeVisible();
    await keepScreen(page, `archived-rows-${width}`);

    const heights = Object.fromEntries(
      await root
        .locator('[role="row"]')
        .evaluateAll((rows) =>
          rows.map((row) => [
            row.querySelector('.ticket-summary')?.textContent,
            row.getBoundingClientRect().height,
          ]),
        ),
    );

    expect(heights.Standup).toBeGreaterThan(0);
    expect(heights['Archived run']).toBe(heights.Standup);
    expect(heights['Snoozed response']).toBe(heights.Standup);
  });
}

test('shows 50 archived rows on a phone that fit its width and scroll to Show more', async ({
  page,
  openSidebar,
}) => {
  await openSidebar('?manyArchived', { width: 390, height: 844 });
  await openNavigation(page);

  const root = sidebarRoot(page);
  const list = root.getByRole('grid', { name: 'Archived conversations' });

  await root.locator('.ticket-heading-toggle', { hasText: 'Archived' }).click();
  await expect(list.getByRole('row')).toHaveCount(50);
  await animationsDone(root);

  const overflow = await list
    .getByRole('row')
    .evaluateAll((rows) => rows.filter((row) => row.getBoundingClientRect().right > 390).length);

  expect(overflow).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);

  const more = root.getByRole('button', { name: 'Show more' });

  await more.scrollIntoViewIfNeeded();
  await expect(more).toBeInViewport();
  await keepScreen(page, 'archived-many-390');
  await more.click();
  await expect(list.getByRole('row')).toHaveCount(100);
  await expect(list.getByRole('row').last()).toContainText('Archived chat 100');
});
