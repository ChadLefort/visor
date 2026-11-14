import { fileURLToPath } from 'node:url';

import { animationsDone, expect, fakeBackend, scrollEnd, test } from './browser.fixture';
import { launchPersistentBrowser } from './persistent-browser.fixture';

const HARNESS = new URL('./browser-harness.fixture.ts', import.meta.url);

test('a fake backend streams an EventSource as the test writes to it', async ({
  page,
  openFixture,
}) => {
  const stream = new TransformStream<string, string>();
  const writer = stream.writable.getWriter();

  await fakeBackend(page, (request) =>
    new URL(request.url).pathname === '/api/events'
      ? new Response(stream.readable.pipeThrough(new TextEncoderStream()), {
          headers: { 'content-type': 'text/event-stream' },
        })
      : undefined,
  );
  await openFixture(HARNESS);
  await writer.write('data: first\n\n');
  await expect(page.getByRole('listitem')).toHaveText(['first']);
  // Still open: a buffered answer would never have shown the first.
  await writer.write('data: second\n\n');
  await expect(page.getByRole('listitem')).toHaveText(['first', 'second']);
  await writer.close();
});

test("a fake backend refuses a page that isn't the test's own", async ({ browser }) => {
  const context = await browser.newContext();

  try {
    await expect(fakeBackend(await context.newPage(), () => undefined)).rejects.toThrow(
      "fakeBackend takes a page from this harness's `test`.",
    );
  } finally {
    await context.close();
  }
});

test('a fixture opens at the path it asks for, and reloads wherever it has moved', async ({
  page,
  openFixture,
}) => {
  await openFixture(HARNESS, { path: '/', search: '?from=start' });
  expect(new URL(page.url()).pathname).toBe('/');
  await page.evaluate("window.moveTo('/somewhere/else')");
  await page.reload();
  expect(new URL(page.url()).pathname).toBe('/somewhere/else');
  await expect(page.getByRole('list')).toBeAttached();
});

test('a smooth scroll is read where it ends, not on its way there', async ({ page }) => {
  await page.setContent(
    '<div id="scroller" style="height: 100px; overflow: auto; scroll-behavior: smooth"><div style="height: 5000px"></div></div>',
  );

  const scroller = page.locator('#scroller');
  const ended = await scrollEnd(scroller);

  await scroller.evaluate((element) => {
    element.scrollTop = 4000;
  });
  await ended();
  expect(await scroller.evaluate((element) => element.scrollTop)).toBe(4000);
});

test('an element is measured where its animation ends, not on its way there', async ({ page }) => {
  await page.setContent(
    '<style>body { margin: 0 } @keyframes slide { from { transform: translateX(-200px) } } #box { width: 50px; height: 50px; animation: slide 400ms }</style><div id="box"></div>',
  );

  const box = page.locator('#box');

  await animationsDone(box);
  expect((await box.boundingBox())?.x).toBe(0);
});

test('a persistent browser that hangs on its way out is killed after its grace', async ({
  launchOptions,
}) => {
  test.setTimeout(15_000);

  const browser = await launchPersistentBrowser({
    executablePath: launchOptions.executablePath,
    args: launchOptions.args,
  });

  const { pid } = browser;

  // Stopped, it never answers the close, which Playwright alone waits 30 seconds on before killing.
  process.kill(pid, 'SIGSTOP');
  await browser.close(500);
  expect(() => process.kill(pid, 0)).toThrow();
});

test.describe('with an extension', () => {
  test.use({ extension: fileURLToPath(new URL('./extension-fixture', import.meta.url)) });

  test('Chromium loads it', async ({ context }) => {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

    expect(worker.url()).toMatch(/^chrome-extension:\/\/[a-p]{32}\/worker\.js$/);
  });

  test('reaches no host but loopback', async ({ page }) => {
    await expect(page.goto('http://example.com/')).rejects.toThrow(/ERR_NAME_NOT_RESOLVED/);
  });
});

test.describe('with an extension at twice the scale', () => {
  test.use({
    extension: fileURLToPath(new URL('./extension-fixture', import.meta.url)),
    deviceScaleFactor: 2,
    viewport: { width: 320, height: 200 },
  });

  // An extension's captureVisibleTab draws at Chromium's own scale, which the page's emulated one
  // doesn't reach.
  test('captures a tab at that scale', async ({ context, page }) => {
    await page.goto('/');
    await page.bringToFront();

    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));

    const png = await worker.evaluate(`(async () => {
      const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      const url = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
      const image = await createImageBitmap(await (await fetch(url)).blob());
      return [image.width, image.height];
    })()`);

    expect(await page.evaluate(() => devicePixelRatio)).toBe(2);
    expect(png).toEqual([640, 400]);
  });
});
