import { expect, fakeBackend, test } from '@visor/testing/browser.fixture';

const RUN = {
  run: {
    id: 7,
    repository: 'example/fixture',
    title: 'Fixture',
    workflow: 'CI',
    branch: 'change',
    event: 'push',
    state: 'failed',
    url: 'https://github.com/example/fixture/actions/runs/7',
    createdAt: '2026-11-06T12:00:00.000Z',
  },
  jobs: [{ id: 9, name: 'Unit tests', state: 'failed', steps: [] }],
};

// What the links show and where they go is in GithubLinks.test.tsx; this is only how they fit.
for (const width of [390, 1280]) {
  test.describe(`at ${width}px`, () => {
    test.use({ viewport: { width, height: 900 }, isMobile: width < 760 });

    test(`GitHub resource links and their menu fit the page at ${width}px`, async ({
      page,
      openFixture,
    }) => {
      await openFixture(new URL('./GithubResourceLinks.fixture.tsx', import.meta.url));
      await expect(page.locator('#github a').first()).toBeAttached();
      await page.locator('#menu button').focus();
      await page.keyboard.press('Enter');
      await expect(page.locator('.resource-menu [role=menuitem]')).toHaveCount(2);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    });

    test(`PR job GitHub link stays on screen at ${width}px`, async ({ page, openFixture }) => {
      await fakeBackend(page, (request) => {
        const { pathname } = new URL(request.url);

        if (request.method !== 'GET')
          return Response.json({ error: 'Read-only fixture.' }, { status: 405 });

        if (pathname === '/api/github/runs/example/fixture/7') return Response.json(RUN);

        if (pathname === '/api/github/jobs/example/fixture/9/log')
          return Response.json({ text: 'fixture log output' });

        return undefined;
      });
      // It routes from its address, as the app does.
      await openFixture(new URL('../ci/ChecksActions.fixture.tsx', import.meta.url), { path: '/' });

      const link = page.locator('.checks-job-actions a[target="_blank"]');

      await expect(link).toBeAttached();
      expect(
        await link.evaluate((element) => {
          const bounds = element.getBoundingClientRect();

          return bounds.width > 0 && bounds.left >= 0 && bounds.right <= innerWidth;
        }),
      ).toBe(true);
    });
  });
}
