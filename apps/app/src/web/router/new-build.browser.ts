import type { Page } from '@playwright/test';
import { backendCaughtUp, expect, test } from '@visor/testing/browser.fixture';

// Stays in Chrome: it proves the reload mark survives a real reload of the page.

// The page's own document loads, as a reload asks for it again.
const documentLoads = (page: Page) => {
  const loads = { count: 0 };

  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) loads.count++;
  });

  return loads;
};

const ready = (page: Page) => expect(page.locator('body')).toHaveAttribute('data-ready', '');

test.beforeEach(async ({ page, openFixture }) => {
  await openFixture(new URL('./new-build.fixture.ts', import.meta.url), { styles: false });
  await ready(page);
});

type LoadError = { missing: boolean; message: string };

const MISSING = {
  missing: true,
  message: 'Failed to fetch dynamically imported module: /assets/Old-1a2b3c.js',
};

// Marks this document, so a reload shows as the mark gone, then fails a load as Vite reports it.
const failLoad = (page: Page, error: LoadError) =>
  page.evaluate(({ missing, message }) => {
    Object.assign(window, { sameDocument: true });
    window.dispatchEvent(
      Object.assign(new Event('vite:preloadError', { cancelable: true }), {
        payload: missing ? new TypeError(message) : new Error(message),
      }),
    );
  }, error);

const sameDocument = (page: Page) => page.evaluate(() => Reflect.get(window, 'sameDocument'));

// Fails a load and proves the page stayed: the backend has caught up with anything it started, and
// no reload was asked for.
const expectStayed = async (page: Page, loads: { count: number }) => {
  const before = loads.count;

  await backendCaughtUp(page);
  expect(loads.count).toBe(before);
  expect(await sameDocument(page)).toBe(true);
};

test('reloads once for a file an older build had, and not again straight after', async ({
  page,
}) => {
  const loads = documentLoads(page);
  const reloaded = page.waitForEvent('load');

  await failLoad(page, MISSING);
  // The reload's own load event, then the new document unmarked and watching again.
  await reloaded;
  await ready(page);
  expect(await sameDocument(page)).toBeUndefined();
  expect(loads.count).toBe(1);

  // The reloaded page is missing it too, so it stays put and shows the error.
  await failLoad(page, MISSING);
  await expectStayed(page, loads);
});

test('leaves code that threw as it loaded to its own retry', async ({ page }) => {
  const loads = documentLoads(page);

  await failLoad(page, { missing: false, message: 'Cannot read properties of undefined' });
  await expectStayed(page, loads);
});
