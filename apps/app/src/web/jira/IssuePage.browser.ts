import type { Page } from '@playwright/test';
import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { pageBoxes, settledOn } from '@/web/panels/page-boxes.fixture';

import { jiraBackend } from './jira-backend.fixture';

// The demo's issue loads into the place its skeleton held: the header with its key and actions,
// the description, the comments' heading, the comment and the reply box, beside the details.

const PARTS = [
  '.pull-header',
  '.pull-header h1',
  '.pull-header-meta',
  '.pull-header .page-actions',
  '.page-columns',
  '.feed > *',
  '.page-aside > *',
  '.aside-fact-row',
] as const;

const boxes = (page: Page) => pageBoxes(page, PARTS);

for (const width of [1280, 390])
  test(`the issue lands where its skeleton stood, key, details, comment and all, at ${width}px`, async ({
    page,
    openFixture,
  }) => {
    const { promise, resolve } = Promise.withResolvers<void>();
    const backend = jiraBackend();

    await page.setViewportSize({ width, height: 900 });

    try {
      await fakeBackend(page, async (request) => {
        const { pathname } = new URL(request.url);

        // People's photos, which set the height of the rows they're in.
        if (pathname === '/api/jira/avatar')
          return new Response(
            '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="teal"/></svg>',
            { headers: { 'content-type': 'image/svg+xml' } },
          );

        if (pathname.startsWith('/api/jira/issues/')) await promise;

        return backend.handleRequest(request);
      });
      await openFixture(new URL('./IssuePage.fixture.tsx', import.meta.url));
      await expect(page.getByRole('status', { name: 'Reading the issue' })).toBeAttached();
      // The key comes from the address, so it's there already.
      await expect(page.locator('.pull-header .issue-key')).toHaveText('TEST-436');
      await page.evaluate(() => document.fonts.ready.then(() => undefined));

      const loading = await boxes(page);

      resolve();
      await expect(page.locator('#issue-title')).toBeAttached();
      await expect(page.locator('[aria-busy], .bone')).toHaveCount(0);

      const loaded = await boxes(page);

      // Assignee, reporter, priority and labels, as many fact rows as the skeleton drew.
      expect(loaded['.aside-fact-row']).toHaveLength(4);

      // The issue's own run is its linked work, as in the demo.
      await expect(page.locator('.panel-linked-item')).toHaveCount(1);
      expect(settledOn(loaded, loading)).toEqual(loading);
    } finally {
      resolve();
    }
  });
