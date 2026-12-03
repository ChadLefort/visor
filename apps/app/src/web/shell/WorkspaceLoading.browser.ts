import { expect, fakeBackend, test } from '@visor/testing/browser/browser.fixture';

const FIXTURE = new URL('./WorkspaceLoading.fixture.tsx', import.meta.url);

test.use({ viewport: { width: 1280, height: 800 } });

test('a switch draws the workspace’s outline, asking the server nothing, and a launch shows the mascot', async ({
  page,
  openFixture,
}) => {
  const asked: string[] = [];

  await fakeBackend(page, (request) => {
    asked.push(new URL(request.url).pathname);
  });
  await openFixture(FIXTURE, { search: '?switched' });

  await expect(page.locator('.sidebar-rail')).toBeVisible();
  await expect(page.locator('.topbar')).toBeAttached();
  await expect(page.getByText('Connecting to Visor')).toBeAttached();
  await expect(page.locator('.startup-mark')).toHaveCount(0);
  // A request refused before the switch signs in would read as signed out.
  expect(asked).toEqual([]);

  await openFixture(FIXTURE);
  await expect(page.locator('.startup-mark')).toBeVisible();
  await expect(page.locator('.sidebar-rail')).toHaveCount(0);
});
