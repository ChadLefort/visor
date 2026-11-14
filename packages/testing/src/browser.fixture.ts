import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  type BrowserContext,
  chromium,
  expect,
  type Locator,
  type Page,
  test as base,
} from '@playwright/test';

import { builtPage } from './browser-builds.fixture';
import { type HandleRequest, pageHtml, startFixtureServer } from './browser-server.fixture';
import { failIfTouched } from './isolation';
import { launchPersistentBrowser } from './persistent-browser.fixture';

export { expect } from '@playwright/test';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));

type FixtureServer = ReturnType<typeof startFixtureServer>;

// Each test's server, by its browser context, which `fakeBackend` hands the streams it can't answer
// through a route.
const servers = new WeakMap<BrowserContext, FixtureServer>();

export type OpenFixture = (
  entry: URL,
  options?: { search?: string; path?: string; styles?: boolean },
) => Promise<void>;

/**
 * Playwright's test for one component or page on a fixture backend. Its page answers every `/api/`
 * request with a 404 until the test fakes it, so a fixture page never reaches a real backend, and
 * each test gets a fresh browser context and a server of its own: no storage, cookies, service
 * workers or open streams carry over.
 *
 * `test.use({ extension: folder })` loads an unpacked extension instead, in Playwright's own
 * Chromium, since branded Chrome no longer takes `--load-extension`.
 */
export const test = base.extend<{
  openFixture: OpenFixture;
  extension: string | undefined;
  isolation: void;
  fixtureServer: FixtureServer;
}>({
  // The config's guard refused a real CLI, home or host: the test that did it fails.
  isolation: [
    async ({}, use) => {
      await use();
      failIfTouched();
    },
    { auto: true },
  ],
  // Stopped with its test, so a stream the test left open ends with it.
  fixtureServer: async ({}, use) => {
    const fixtures = startFixtureServer();

    try {
      await use(fixtures);
    } finally {
      await fixtures.server.stop(true);
    }
  },
  baseURL: async ({ fixtureServer }, use) => use(fixtureServer.server.url.origin),
  extension: [undefined, { option: true }],
  // Its own context rather than Playwright's, which would open one an extension's test never uses.
  context: async (
    {
      extension,
      fixtureServer,
      browser,
      launchOptions,
      baseURL,
      viewport,
      deviceScaleFactor,
      locale,
      timezoneId,
      reducedMotion,
    },
    use,
  ) => {
    if (!extension) {
      // Playwright gives it the project's options and traces it, as it does its own.
      const context = await browser.newContext();

      servers.set(context, fixtureServer);
      await use(context);
      await context.close();

      return;
    }

    // Named outright, since the runner's launch options name branded Chrome for every launch.
    const loaded = await launchPersistentBrowser({
      executablePath: chromium.executablePath(),
      // After the project's own, so loopback stays the only host that resolves.
      args: [
        ...(launchOptions.args ?? []),
        `--disable-extensions-except=${extension}`,
        `--load-extension=${extension}`,
        // The extension's captureVisibleTab draws at the browser's scale, not a page's emulated one.
        ...(deviceScaleFactor ? [`--force-device-scale-factor=${deviceScaleFactor}`] : []),
      ],
      baseURL,
      viewport,
      deviceScaleFactor,
      locale,
      timezoneId,
      reducedMotion,
    });

    servers.set(loaded.context, fixtureServer);
    await use(loaded.context);
    // Bounded, so a browser that hangs on its way out is killed within the test's teardown.
    await loaded.close();
  },
  page: async ({ page }, use) => {
    await page.route('**/api/**', (route) =>
      route.fulfill({
        status: 404,
        json: { error: `No fake answers ${new URL(route.request().url()).pathname}` },
      }),
    );
    await use(page);
  },
  /**
   * Opens a fixture page, like `new URL('./Thing.fixture.tsx', import.meta.url)`, and waits for its
   * load event. The global setup built it before the run; one it didn't build fails, saying why. It
   * opens at `/fixture/<its path>`, or `path`, with `search`; any other page on the server, as after
   * a `pushState` and a reload, gets it too. `styles: false` leaves out the stylesheets its imports
   * build, for a page laid out unstyled.
   */
  openFixture: async ({ page, fixtureServer }, use) => {
    // Typed outright, since the site's tsc doesn't infer a defaulted options argument's names.
    await use(async (entry, options: Parameters<OpenFixture>[1] = {}) => {
      const { search = '', path, styles = true } = options;
      const built = builtPage(fileURLToPath(entry));

      fixtureServer.show(pageHtml(built, styles));
      await page.goto(`${path ?? `/fixture/${relative(ROOT, fileURLToPath(entry))}`}${search}`);
    });
  },
});

const STREAM = 'text/event-stream';

/**
 * Answers the page's requests to `url` (by default `/api/`) in the test's process with
 * `handleRequest`, which takes a web `Request` and returns a `Response`, or nothing to leave the
 * request to an earlier route and at last the 404. A request for a stream, like an `EventSource`,
 * goes on to the test's server, which answers it with the same handlers as it streams. Register
 * it before opening the page. It runs in the Playwright worker, on Bun, so it can read real files.
 */
export const fakeBackend = async (page: Page, handleRequest: HandleRequest, url = '**/api/**') => {
  const server = servers.get(page.context());

  if (!server) throw new Error("fakeBackend takes a page from this harness's `test`.");

  server.handlers.push(handleRequest);
  await page.route(url, async (route) => {
    const request = route.request();

    if ((await request.headerValue('accept'))?.includes(STREAM)) return route.continue();

    const body = request.postDataBuffer();

    const response = await handleRequest(
      new Request(request.url(), {
        method: request.method(),
        headers: request.headers(),
        body: body ? Uint8Array.from(body) : undefined,
      }),
    );

    if (!response) return route.fallback();

    await route.fulfill({
      status: response.status,
      headers: Object.fromEntries(response.headers),
      body: Buffer.from(await response.arrayBuffer()),
    });
  });
};

/**
 * Resolves once every request the page had already started has reached the fake backend, as a
 * fetch of its own goes after them. Await it before checking that the page asked for nothing.
 */
export const backendCaughtUp = async (page: Page) => {
  await page.evaluate(() => fetch('/api/caught-up').then(() => undefined));
};

/**
 * Waits for a bottom sheet to open, finish entering and take focus, as it does a moment after: a
 * sheet still sliding in moves under the pointer, scrolling to reach it closes it, and a key sent
 * before focus is inside goes to the page behind.
 */
export const sheetSettled = async (page: Page) => {
  await expect(
    page.locator('.bottom-sheet-overlay[data-expanded]:not([data-entering])'),
  ).toBeVisible();
  await expect(page.locator('.bottom-sheet :focus')).toBeAttached();
};

/**
 * Waits for the open bottom sheet to rest all the way up: its foot on the screen's bottom edge and
 * none of it below, with no drag, however late its content came or the screen changed size.
 */
export const sheetAtRest = (page: Page) =>
  expect
    .poll(() =>
      page.locator('.bottom-sheet').evaluate((sheet) => {
        const { top, bottom } = sheet.getBoundingClientRect();

        return {
          top: top >= 0,
          bottom: Math.round(bottom - innerHeight),
          expanded: !!sheet.closest('.bottom-sheet-overlay[data-expanded]'),
        };
      }),
    )
    .toEqual({ top: true, bottom: 0, expanded: true });

/**
 * Opens a bottom sheet with `open` as a phone's keyboard goes away: the screen is a keyboard
 * shorter until the sheet starts to slide in, then gets its height back, as it does when a button
 * beside a focused field opens one. The installed iPhone app resizes its window that way.
 */
export const openAsKeyboardCloses = async (page: Page, open: () => Promise<void>) => {
  const size = page.viewportSize();

  if (!size) throw new Error('openAsKeyboardCloses needs a page with a viewport.');

  await page.setViewportSize({ width: size.width, height: size.height - 380 });
  await open();
  await page.waitForFunction(
    () => (document.querySelector('[data-sheet-scroll]')?.scrollTop ?? 0) > 0,
    undefined,
    { polling: 'raf' },
  );
  await page.setViewportSize(size);
};

/**
 * Arms a wait for `scrollend` on `scroller`, before the input that scrolls it: a wheel, a key or a
 * smooth `scrollTo` goes on moving for a while after it's sent. Call what it returns once the input
 * is sent, and read positions after it resolves.
 */
export const scrollEnd = async (scroller: Locator) => {
  const armed = await scroller.evaluateHandle((element) => ({
    ended: new Promise<void>((resolve) => {
      element.addEventListener('scrollend', () => resolve(), { once: true });
    }),
  }));

  return async () => {
    await armed.evaluate(({ ended }) => ended);
    await armed.dispose();
  };
};

/**
 * Resolves once every animation running in `element` and below it has finished. Wait first for
 * something that says the motion has started, since before then there's nothing to wait for.
 */
export const animationsDone = (element: Locator) =>
  element.evaluate((root) =>
    Promise.all(
      root
        .getAnimations({ subtree: true })
        // One cancelled part way, as when what it animated went away, is done too.
        .map((animation) => animation.finished.catch(() => undefined)),
    ).then(() => undefined),
  );

const KEY_GAP_S = 0.01;
const ALT = 1;
const CTRL = 2;
const SHIFT = 8;

// What a Mac's Option key types on each key, which the app and Vim read as Alt by the key's code.
const OPTION: Record<string, string> = {
  a: 'å',
  b: '∫',
  c: 'ç',
  d: '∂',
  f: 'ƒ',
  g: '©',
  h: '˙',
  i: 'ˆ',
  j: '∆',
  k: '˚',
  l: '¬',
  m: 'µ',
  o: 'ø',
  p: 'π',
  q: 'œ',
  r: '®',
  s: 'ß',
  t: '†',
  v: '√',
  w: '∑',
  x: '≈',
  y: '¥',
  z: 'Ω',
  '[': '“',
  ']': '‘',
};

// Where a key sits: letters, digits, Space and the brackets, as Vim's and the leader's keys are.
const keyCode = (key: string) => {
  if (key === ' ') return { code: 'Space', windowsVirtualKeyCode: 32 };

  if (key === '[') return { code: 'BracketLeft', windowsVirtualKeyCode: 219 };

  if (key === ']') return { code: 'BracketRight', windowsVirtualKeyCode: 221 };

  if (!/^[a-z0-9]$/i.test(key)) throw new Error(`No key for ${JSON.stringify(key)}.`);

  const upper = key.toUpperCase();

  return {
    code: /\d/.test(key) ? `Digit${key}` : `Key${upper}`,
    windowsVirtualKeyCode: upper.charCodeAt(0),
  };
};

/**
 * One key as Chrome takes it: a character, a capital with Shift held, `Ctrl+k`, or `Alt+j` as a Mac
 * sends it, the Option character (∆) on the letter's key.
 */
const keyEvent = (name: string) => {
  const chord = /^(Ctrl|Alt)\+(.)$/.exec(name);

  if (!chord) {
    const shifted = /^[A-Z]$/.test(name);

    return { key: name, ...keyCode(name), modifiers: shifted ? SHIFT : 0, text: name };
  }

  const [, modifier, key = ''] = chord;

  if (modifier === 'Ctrl') return { key, ...keyCode(key), modifiers: CTRL, text: undefined };

  const typed = OPTION[key];

  if (!typed) throw new Error(`No Option character for ${JSON.stringify(key)}.`);

  return { key: typed, ...keyCode(key), modifiers: ALT, text: typed };
};

type Sequence = string | readonly string[];

/**
 * Keys stamped as typed 10 ms apart, however long the test takes between them: each `type` goes on
 * from where the last left off, so only the page, never a busy machine's gap, can split a sequence
 * typed across several calls. `typeSequence` types one sequence this way.
 */
export const stampedKeys = async (page: Page) => {
  const session = await page.context().newCDPSession(page);
  let timestamp = Date.now() / 1000;

  return {
    type: async (sequence: Sequence) => {
      for (const name of typeof sequence === 'string' ? [...sequence] : sequence) {
        const { text, ...event } = keyEvent(name);

        await session.send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          text,
          timestamp,
          ...event,
        });
        await session.send('Input.dispatchKeyEvent', { type: 'keyUp', timestamp, ...event });
        timestamp += KEY_GAP_S;
      }
    },
    detach: () => session.detach(),
  };
};

/**
 * Types a key sequence, like ` e` or `gg`, with each key stamped as typed 10 ms after the last,
 * however long a busy machine takes to send it, so the app's 800 ms window between a sequence's
 * keys never splits it. A list holds keys a string can't, like `['q', 'Ctrl+k']` or `['Alt+j']`
 * for a Mac's Option and J, which types ∆; see `keyEvent`. Use `page.keyboard` for single plain
 * keys and text; only sequences, chords Vim reads and Option characters need this.
 */
export const typeSequence = async (page: Page, sequence: Sequence) => {
  const keys = await stampedKeys(page);

  try {
    await keys.type(sequence);
  } finally {
    await keys.detach();
  }
};
