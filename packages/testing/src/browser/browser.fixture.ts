import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { chromium, expect, test as base } from '@playwright/test';
import type { BrowserContext, Locator, Page, PageScreenshotOptions } from '@playwright/test';
import { MULTIPLEX_STREAM_PATH } from '@visor/shared/streams/multiplex';

import { failIfTouched } from '../isolation/isolation';
import { builtPage } from './browser-builds.fixture';
import { pageHtml, startFixtureServer } from './browser-server.fixture';
import type { HandleRequest } from './browser-server.fixture';
import { launchPersistentBrowser } from './persistent-browser.fixture';

export { expect } from '@playwright/test';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));

type FixtureServer = ReturnType<typeof startFixtureServer>;

const servers = new WeakMap<BrowserContext, FixtureServer>();

export type OpenFixture = (
  entry: URL,
  options?: { search?: string; path?: string; styles?: boolean },
) => Promise<void>;

export const test = base.extend<{
  openFixture: OpenFixture;
  extension: string | undefined;
  isolation: void;
  fixtureServer: FixtureServer;
}>({
  isolation: [
    async ({}, use) => {
      await use();
      failIfTouched();
    },
    { auto: true },
  ],
  fixtureServer: async ({}, use) => {
    const fixtures = startFixtureServer();

    try {
      await use(fixtures);
    } finally {
      fixtures.close();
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
      const context = await browser.newContext();

      servers.set(context, fixtureServer);
      await use(context);
      await context.close();

      return;
    }

    // Branded Chrome no longer accepts --load-extension; force Playwright's Chromium over the project's channel.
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
    await loaded.close();
  },
  page: async ({ page }, use) => {
    await page.route('**/api/**', (route) => {
      const { pathname } = new URL(route.request().url());

      if (isMultiplexPath(pathname)) return route.continue();

      return route.fulfill({
        status: 404,
        json: { error: `No fake answers ${pathname}` },
      });
    });
    await use(page);
  },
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

const isMultiplexPath = (pathname: string) =>
  pathname === MULTIPLEX_STREAM_PATH || pathname.startsWith(`${MULTIPLEX_STREAM_PATH}/`);

export const keepScreen = async (
  page: Page,
  name: string,
  {
    prepare,
    ...options
  }: PageScreenshotOptions & { prepare?: () => Promise<PageScreenshotOptions | void> } = {},
) => {
  if (!process.env.KEEP_SCREENS) return;

  // oxlint-disable-next-line visor/comments -- web fonts shift layout, settled after two frames
  // The fonts, then two frames for the layout they change.
  await page.evaluate(() =>
    document.fonts.ready.then(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(resolve));
        }),
    ),
  );

  const prepared = await prepare?.();

  await test.info().attach(name, {
    body: await page.screenshot({ animations: 'disabled', ...options, ...prepared }),
    contentType: 'image/png',
  });
};

export const fakeBackend = async (page: Page, handleRequest: HandleRequest, url = '**/api/**') => {
  const server = servers.get(page.context());

  if (!server) throw new Error("fakeBackend takes a page from this harness's `test`.");

  server.handlers.push(handleRequest);
  await page.route(url, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());

    // Playwright page.route cannot stream SSE; let the fixture server handle text/event-stream.
    if ((await request.headerValue('accept'))?.includes(STREAM) || isMultiplexPath(pathname)) {
      return route.continue();
    }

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

export const backendCaughtUp = async (page: Page) => {
  await page.evaluate(() => fetch('/api/caught-up').then(() => undefined));
};

export const sheetSettled = async (page: Page) => {
  await expect(
    page.locator('.bottom-sheet-overlay[data-expanded]:not([data-entering])'),
  ).toBeVisible();
  await expect(page.locator('.bottom-sheet :focus')).toBeAttached();
};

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

export const animationsDone = (element: Locator) =>
  element.evaluate((root) =>
    Promise.all(
      root
        .getAnimations({ subtree: true })
        // oxlint-disable-next-line visor/comments -- Web Animations never settles finished for an endless animation
        // An endless one, like a loading ring's turn or the mascot's float, never finishes.
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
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
 * Dispatches keys via CDP with synthetic 10 ms timestamps so slow machines never trip the app's
 * 800 ms key-sequence timeout across calls.
 */
export const stampedKeys = async (page: Page) => {
  const session = await page.context().newCDPSession(page);
  let timestamp = Date.now() / 1000;

  return {
    type: async (sequence: Sequence) => {
      for (const name of typeof sequence === 'string' ? Array.from(sequence) : sequence) {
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

// oxlint-disable-next-line visor/comments -- Mod and Ctrl are one key off a Mac
/**
 * Vim's move up or right a pane, where the page also has an app shortcut on ⌘K or ⌘L. Off a Mac that
 * shortcut is Ctrl+K or Ctrl+L and wins, so the move is Vim's longer way there.
 */
export const movePane = async (page: Page, key: 'k' | 'l') => {
  if (process.platform !== 'darwin') await page.keyboard.press('Control+w');

  await page.keyboard.press(process.platform === 'darwin' ? `Control+${key}` : key);
};

export const typeSequence = async (page: Page, sequence: Sequence) => {
  const keys = await stampedKeys(page);

  try {
    await keys.type(sequence);
  } finally {
    await keys.detach();
  }
};

export const keyHandled = async (page: Page, keys: string) => {
  const listening = await page.evaluateHandle(
    (code) => ({
      handled: new Promise<boolean>((resolve) => {
        window.addEventListener('keydown', (event) => {
          if (event.code === code) resolve(event.defaultPrevented);
        });
      }),
    }),
    keys.slice(keys.lastIndexOf('+') + 1),
  );

  await page.keyboard.press(keys);

  return listening.evaluate(({ handled }) => handled);
};
