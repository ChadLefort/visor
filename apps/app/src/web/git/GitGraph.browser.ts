import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { gitBackend } from './git-backend.fixture';
import { HUGE_COMMITS } from './git-graph.fixture';

const rows = (page: Page) => page.locator('.git-graph-row');

const open = async (
  page: Page,
  openFixture: (url: URL, options?: { search?: string }) => Promise<void>,
  variant: string,
) => {
  const backend = gitBackend({ huge: true });

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./GitGraph.fixture.tsx', import.meta.url), {
    search: `?variant=${variant}`,
  });

  return backend;
};

test.use({ viewport: { width: 1280, height: 900 } });

for (const variant of ['panel', 'table']) {
  test(`the ${variant} graph of a 100,000-commit repository draws only the rows in view and pages as it scrolls`, async ({
    page,
    openFixture,
  }) => {
    const started = Date.now();
    const backend = await open(page, openFixture, variant);

    await expect(rows(page).first()).toBeVisible();

    const firstPaint = Date.now() - started;

    expect(backend.graphPages).toHaveLength(1);
    expect(await rows(page).count()).toBeLessThan(60);
    await expect(page.getByText(/\+\d+ branches folded/)).toBeVisible();

    const scroller = page.locator('.git-graph-rows');
    const scrolled = Date.now();

    for (let step = 0; step < 5; step++) {
      const height = await scroller.evaluate((element) => element.scrollHeight);

      await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await expect
        .poll(() => scroller.evaluate((element) => element.scrollHeight))
        .toBeGreaterThan(height);
    }

    expect(backend.graphPages.length).toBeGreaterThan(5);
    expect(backend.graphPages.length).toBeLessThan(HUGE_COMMITS / 200);
    expect(await rows(page).count()).toBeLessThan(60);

    // Reported, not gated: timings here depend on the machine.
    test
      .info()
      .annotations.push(
        { type: 'first paint ms', description: String(firstPaint) },
        { type: 'five pages scrolled ms', description: String(Date.now() - scrolled) },
      );
  });
}

test('a graph whose refs moved while it scrolled starts again from its first page', async ({
  page,
  openFixture,
}) => {
  const backend = gitBackend({ huge: true, expireCursor: true });

  await fakeBackend(page, backend.handle);
  await openFixture(new URL('./GitGraph.fixture.tsx', import.meta.url));
  await expect(rows(page).first()).toBeVisible();
  await page
    .locator('.git-graph-rows')
    .evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect
    .poll(() => backend.graphPages.filter((search) => !search.includes('cursor')).length)
    .toBe(2);
  await expect(rows(page).first()).toBeVisible();
});
