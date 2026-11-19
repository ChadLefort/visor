import { describe, expect, it, mock } from 'bun:test';
import { runInNewContext } from 'node:vm';
import { inflateSync } from 'node:zlib';

import { appIconPng } from '@visor/brand/image.node';
import { INTRO_MS } from '@visor/brand/intro';
import { LAUNCH_BACKGROUND } from '@visor/brand/palette';
import { ONE_DARK } from '@visor/shared/appearance/themes';

import { resumePage } from '@/web/instances/recovery';

import { manifest, serviceWorker } from './documents';
import { launchIntroCss, launchIntroScript } from './launch-intro';
import { offlineCsp, offlineHtml, safePage } from './offline-page';
import { registerPwa } from './registration';
import { pwaResponse } from './routes.server';
import { splashLinks } from './splash';

const origin = 'https://visor.example';

const request = (path: string, init?: RequestInit) =>
  new Request(`${origin}${path}`, {
    ...init,
    headers: { host: 'visor.example', ...init?.headers },
  });

const response = (path: string, init?: RequestInit) => {
  const result = pwaResponse(request(path, init), origin);

  if (!result) {
    throw new Error('Missing PWA response.');
  }

  return result;
};

// An RGBA PNG's pixels as hex colours, rows of columns; sentinelPng writes no row filters.
const pixels = (png: Buffer) => {
  const width = png.readUInt32BE(16);
  const rows = inflateSync(png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8));

  return (x: number, y: number) =>
    `#${rows.subarray(y * (width * 4 + 1) + 1 + x * 4, y * (width * 4 + 1) + 4 + x * 4).toString('hex')}`;
};

// How wide Sentinel is against the tile it's drawn on, across the image's middle row. The tile is
// every pixel with any opacity; the mark, those that aren't the panel colour.
const markShare = (png: Buffer) => {
  const width = png.readUInt32BE(16);
  const rows = inflateSync(png.subarray(png.indexOf('IDAT') + 4, png.indexOf('IEND') - 8));
  const row = Math.floor(png.readUInt32BE(20) / 2) * (width * 4 + 1) + 1;

  const columns = Array.from({ length: width }, (_, x) =>
    rows.subarray(row + x * 4, row + x * 4 + 4),
  );

  const extent = (drawn: number[]) => (drawn.at(-1) ?? 0) - (drawn[0] ?? 0) + 1;

  const tile = columns.flatMap((pixel, x) => ((pixel[3] ?? 0) > 0 ? [x] : []));

  const mark = columns.flatMap((pixel, x) =>
    (pixel[3] ?? 0) > 0 && `#${pixel.subarray(0, 3).toString('hex')}` !== LAUNCH_BACKGROUND
      ? [x]
      : [],
  );

  return extent(mark) / extent(tile);
};

const png = async (path: string) => Buffer.from(await response(path).arrayBuffer());

const manifestTests = () => {
  it('serves the manifest with same-origin identity, launch, scope and icons', async () => {
    const result = response('/manifest.webmanifest');

    expect(result.headers.get('content-type')).toBe('application/manifest+json');
    expect(await result.json()).toEqual(manifest);

    for (const path of [
      manifest.id,
      manifest.start_url,
      manifest.scope,
      ...manifest.icons.map((icon) => icon.src),
    ]) {
      expect(new URL(path, origin).origin).toBe(origin);
    }
  });

  it("keeps Sentinel inside the maskable icons' central 80% circle, on the panel colour", async () => {
    for (const size of [192, 512]) {
      const at = pixels(await png(`/pwa/icon-${size}.png`));
      const outside = [];

      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++)
          if (
            Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2) > size * 0.4 &&
            at(x, y) !== LAUNCH_BACKGROUND
          )
            outside.push([x, y]);

      expect(outside).toEqual([]);

      expect(at(size / 2, size / 2 - 2)).toBe(ONE_DARK.accent);
    }
  });
};

const iconAndSplashTests = () => {
  it('serves the icons as PNGs through SSR routes, including the Apple icon and the favicon', async () => {
    for (const size of [180, 192, 512]) {
      const result = response(`/pwa/icon-${size}.png`);
      const bytes = Buffer.from(await result.arrayBuffer());

      expect(result.headers.get('content-type')).toBe('image/png');
      expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(bytes.readUInt32BE(16)).toBe(size);
      expect(bytes.readUInt32BE(20)).toBe(size);
      expect(result.headers.get('content-length')).toBe(String(bytes.length));
    }
  });

  it('serves a launch image for every screen the page names, and only those', async () => {
    for (const link of splashLinks) {
      const [width, height] = (/(\d+)x(\d+)\.png$/.exec(link.href) ?? []).slice(1).map(Number);
      const result = response(link.href);
      const bytes = Buffer.from(await result.arrayBuffer());

      expect(link.media).toContain('-webkit-device-pixel-ratio');
      expect(result.headers.get('content-type')).toBe('image/png');
      expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([width, height]);
    }

    expect(pwaResponse(request('/pwa/splash-100x100.png'), origin)).toBeUndefined();
  });

  it('draws the launch image as the bare panel, for the intro to build Sentinel on', async () => {
    // The iPhone 17: 402 by 874 points at three pixels to a point.
    const at = pixels(await png('/pwa/splash-1206x2622.png'));

    for (const [x, y] of [
      [0, 0],
      [603, 1311],
      [1205, 2621],
    ] as const)
      expect(at(x, y)).toBe(LAUNCH_BACKGROUND);
  });

  it("fills four fifths of the iPhone's home screen icon with Sentinel's sphere, on a tile that shows", async () => {
    const at = pixels(await png('/pwa/icon-180.png'));

    // A shade lighter than the panel, so its edge shows on a dark wallpaper.
    expect(at(0, 0)).toBe(ONE_DARK.border);

    const drawn = Array.from({ length: 180 }, (_, x) => x).filter(
      (x) => at(x, 90) !== ONE_DARK.border,
    );

    expect(((drawn.at(-1) ?? 0) - (drawn[0] ?? 0) + 1) / 180).toBeCloseTo(0.83, 2);
  });

  it('gives notifications the app icon, its sphere filling the tile as in the Dock', async () => {
    const result = response('/pwa/notification-icon.png');
    const icon = Buffer.from(await result.arrayBuffer());

    expect(result.headers.get('content-type')).toBe('image/png');
    expect(icon).toEqual(Buffer.from(appIconPng(512)));

    const share = markShare(icon);

    expect(share).toBeCloseTo(markShare(Buffer.from(appIconPng(1024))), 1);
    // The maskable icon it replaces kept the sphere to about half its tile.
    expect(markShare(await png('/pwa/icon-192.png'))).toBeLessThan(0.6);
    expect(share).toBeGreaterThan(0.75);
  });

  it('serves the favicon as Sentinel on its tile', async () => {
    const result = response('/pwa/favicon.svg');

    expect(result.headers.get('content-type')).toBe('image/svg+xml');
    expect(await result.text()).toContain(`fill="${ONE_DARK.accent}"`);
  });
};

const headerAndOriginTests = () => {
  it('lets another instance load only the public icon, to see whether this one answers', () => {
    const headers = { 'sec-fetch-site': 'cross-site', 'sec-fetch-dest': 'image' };
    const icon = response('/pwa/icon-192.png', { headers });

    expect(icon.status).toBe(200);
    expect(icon.headers.get('cross-origin-resource-policy')).toBe('cross-origin');
    expect(response('/manifest.webmanifest', { headers }).status).toBe(403);
    expect(response('/offline.html', { headers }).status).toBe(403);
  });

  it('serves safe update headers, HEAD, offline help and method refusal', async () => {
    for (const path of ['/manifest.webmanifest', '/sw.js', '/offline.html', '/pwa/icon-192.png']) {
      const get = response(path);
      const head = response(path, { method: 'HEAD' });

      expect(get.headers.get('cache-control')).toBe('no-store');
      expect(get.headers.get('x-content-type-options')).toBe('nosniff');
      expect(get.headers.get('cross-origin-resource-policy')).toBe(
        path === '/pwa/icon-192.png' ? 'cross-origin' : 'same-origin',
      );
      expect(head.headers.get('content-length')).toBe(get.headers.get('content-length'));
      expect(await head.text()).toBe('');
      expect(response(path, { method: 'POST' }).status).toBe(405);
    }

    expect(response('/sw.js').headers.get('content-type')).toBe('text/javascript; charset=utf-8');
    expect(response('/sw.js').headers.get('service-worker-allowed')).toBe('/');
    expect(await response('/offline.html').text()).toBe(offlineHtml);
    expect(offlineHtml).toContain('backend is running');
    expect(offlineHtml).toContain('cannot confirm whether an action completed');
    expect(pwaResponse(request('/api/tickets'), origin)).toBeUndefined();
    expect(pwaResponse(request('/pwa/missing.png'), origin)).toBeUndefined();
  });

  it('refuses foreign URL origins, Host, Origin and cross-site requests', () => {
    expect(
      pwaResponse(
        new Request('https://foreign.example/sw.js', { headers: { host: 'visor.example' } }),
        origin,
      )?.status,
    ).toBe(403);

    const foreignHeaders: Record<string, string>[] = [
      { host: 'foreign.example' },
      { origin: 'https://foreign.example' },
      { 'sec-fetch-site': 'cross-site' },
    ];

    for (const headers of foreignHeaders) {
      expect(response('/sw.js', { headers }).status).toBe(403);
    }
  });
};

describe('public PWA responses', () => {
  manifestTests();
  iconAndSplashTests();
  headerAndOriginTests();
});

type FetchEventFixture = {
  request: { url: string; method: string; mode: string };
  respondWith: (result: Promise<Response>) => void;
};

const worker = (fetch: (request: unknown, options?: RequestInit) => Promise<Response>) => {
  let listener: ((event: FetchEventFixture) => void) | undefined;

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      addEventListener: (name: string, callback: (event: FetchEventFixture) => void) => {
        if (name === 'fetch') listener = callback;
      },
    },
    fetch,
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
  });

  return (path: string, mode = 'navigate', method = 'GET') => {
    let result: Promise<Response> | undefined;

    listener?.({
      request: { url: new URL(path, origin).href, mode, method },
      respondWith: (value) => {
        result = value;
      },
    });

    return result;
  };
};

it('never intercepts API, auth, mutation, subresource or external-origin requests', () => {
  const fetch = mock(() => Promise.reject(new Error('offline')));
  const dispatch = worker(fetch);

  for (const path of [
    '/api',
    '/api/tickets',
    '/api/auth/session',
    '/auth',
    '/auth/sign-in',
    'https://foreign.example/',
  ]) {
    expect(dispatch(path)).toBeUndefined();
  }

  expect(dispatch('/', 'cors')).toBeUndefined();
  expect(dispatch('/', 'navigate', 'POST')).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
  expect(serviceWorker).not.toMatch(/caches\.|cache\.put|indexedDB|skipWaiting|clients\.claim/);
});

it('uses network-only navigation, preserves server failures, and falls back without personal data', async () => {
  const online = new Response('current server response', { status: 401 });
  const fetch = mock((_request: unknown, _options?: RequestInit) => Promise.resolve(online));

  expect(await worker(fetch)('/')).toBe(online);
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    cache: 'no-store',
    signal: expect.any(AbortSignal),
  });

  const offline = await worker(mock(() => Promise.reject(new Error('offline'))))(
    '/?ticket=private',
  );

  expect(offline?.status).toBe(503);
  expect(offline?.headers.get('cache-control')).toBe('no-store');
  expect(offline?.headers.get('content-security-policy')).toBe(offlineCsp);
  expect(await offline?.text()).toBe(offlineHtml);

  // A proxy's bare error page while the backend restarts gets the offline page too.
  for (const status of [502, 503, 504]) {
    const proxied = await worker(
      mock(() => Promise.resolve(new Response('Bad Gateway', { status }))),
    )('/');

    expect(await proxied?.text()).toBe(offlineHtml);
  }
});

it('shows recovery when a navigation connects but never answers', async () => {
  let listener: ((event: FetchEventFixture) => void) | undefined;
  let expire = () => {};
  let cleared = false;

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      addEventListener: (name: string, callback: typeof listener) => {
        if (name === 'fetch') listener = callback;
      },
    },
    URL,
    Response,
    AbortController,
    fetch: (_request: unknown, options: RequestInit) =>
      new Promise((_resolve, reject) => {
        options.signal?.addEventListener('abort', () => reject(new Error('Timed out')));
      }),
    setTimeout: (callback: () => void, ms: number) => {
      expect(ms).toBe(8000);
      expire = callback;

      return 1;
    },
    clearTimeout: () => {
      cleared = true;
    },
  });
  let result: Promise<Response> | undefined;

  listener?.({
    request: { url: origin + '/chat/a', method: 'GET', mode: 'navigate' },
    respondWith: (response) => {
      result = response;
    },
  });
  expire();
  expect(await (await result)?.text()).toBe(offlineHtml);
  expect(cleared).toBe(true);
});

it('registers only in supported secure contexts without forcing updates or reloads', async () => {
  const register = mock(() => Promise.reject(new Error('denied')));

  const page = (secure: boolean, serviceWorker?: object) => {
    Object.defineProperty(globalThis, 'isSecureContext', { value: secure, configurable: true });
    Object.defineProperty(navigator, 'serviceWorker', { value: serviceWorker, configurable: true });
  };

  try {
    page(false, { register });
    registerPwa();
    page(true);
    registerPwa();
    expect(register).not.toHaveBeenCalled();
    // A refusal is swallowed, so the page carries on.
    page(true, { register });
    registerPwa();
    await Promise.resolve();
    expect(register).toHaveBeenCalledWith('/sw.js', { scope: '/', updateViaCache: 'none' });
  } finally {
    Reflect.deleteProperty(globalThis, 'isSecureContext');
    Reflect.deleteProperty(navigator, 'serviceWorker');
  }
});

type NotificationClick = {
  notification: { data: { url: string }; close: () => void };
  waitUntil: (value: Promise<void>) => void;
};

type WindowClient = {
  url: string;
  postMessage: ReturnType<typeof mock>;
  focus: ReturnType<typeof mock>;
};

const notificationWorker = () => {
  let click: ((event: NotificationClick) => void) | undefined;
  let windows: WindowClient[] = [];
  const openWindow = mock(() => Promise.resolve());

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      addEventListener: (name: string, callback: (event: NotificationClick) => void) => {
        if (name === 'notificationclick') click = callback;
      },
      clients: { matchAll: async () => windows, openWindow },
    },
    URL,
  });

  const dispatch = async (url: string) => {
    let pending: Promise<void> | undefined;

    click?.({
      notification: { data: { url }, close: () => {} },
      waitUntil: (value) => {
        pending = value;
      },
    });
    await pending;
  };

  const setWindows = (next: WindowClient[]) => {
    windows = next;
  };

  return { dispatch, openWindow, setWindows };
};

it('opens a notification ticket in an existing app window and rejects external targets', async () => {
  const { dispatch, openWindow, setWindows } = notificationWorker();

  await dispatch('/development/PROJ-123');
  expect(openWindow).toHaveBeenCalledWith(`${origin}/development/PROJ-123`);

  const client = {
    url: `${origin}/development/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([client]);
  await dispatch('/development/PROJ-123');
  expect(client.postMessage).toHaveBeenCalledWith({
    type: 'visor-open-ticket',
    ticket: 'PROJ-123',
  });
  expect(client.focus).toHaveBeenCalledTimes(1);

  // A chat goes through the app's router too, rather than reloading the window.
  await dispatch('/chat/chat-1');
  expect(client.postMessage).toHaveBeenLastCalledWith({
    type: 'visor-open-ticket',
    ticket: 'chat-1',
  });

  for (const url of [
    'http://foreign.example/development/PROJ-123',
    'https://foreign.example/api/tickets',
    '/api/tickets/PROJ-123/stop',
    'http://[',
    '/',
  ])
    await dispatch(url);

  expect(openWindow).toHaveBeenCalledTimes(1);
  expect(client.postMessage).toHaveBeenCalledTimes(2);
});

it('opens a reminder in Calendar or Todos through the app, or a new window', async () => {
  const { dispatch, openWindow, setWindows } = notificationWorker();
  const event = '/calendar?date=2026-11-07&home=calendar.work%7Cstandup%7C1';

  await dispatch(event);
  expect(openWindow).toHaveBeenCalledWith(`${origin}${event}`);

  const app = {
    url: `${origin}/development/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([app]);
  await dispatch('/todos?todo=todo-1');
  await dispatch('/calendar/elsewhere');
  expect(app.postMessage.mock.calls).toEqual([
    [{ type: 'visor-open-page', path: '/todos?todo=todo-1' }],
  ] as never);
});

it("opens another instance's page inside the app, which opens first if it isn't already", async () => {
  const { dispatch, openWindow, setWindows } = notificationWorker();
  const mac = 'https://pi-mac.example.com/development/PROJ-7';

  await dispatch('/chat/chat-1');
  await dispatch(mac);

  expect(openWindow.mock.calls).toEqual([
    [`${origin}/chat/chat-1`],
    [`/?instance=${encodeURIComponent(mac)}`],
  ] as never);

  const app = {
    url: `${origin}/development/PROJ-9`,
    postMessage: mock(() => {}),
    focus: mock(() => Promise.resolve()),
  };

  setWindows([app]);
  await dispatch(mac);
  expect(app.postMessage).toHaveBeenCalledWith({ type: 'visor-open-instance', url: mac });
  expect(app.focus).toHaveBeenCalledTimes(1);
});

it('shows each push as a notification that links where the notice points', async () => {
  let push: ((event: unknown) => void) | undefined;

  const showNotification = mock((_title: string, _options: NotificationOptions) =>
    Promise.resolve(),
  );

  runInNewContext(serviceWorker, {
    self: {
      location: { origin },
      registration: { showNotification },
      addEventListener: (name: string, callback: (event: unknown) => void) => {
        if (name === 'push') push = callback;
      },
    },
    URL,
  });

  let pending: Promise<void> | undefined;

  push?.({
    data: {
      json: () => ({
        title: 'PROJ-1 · Blocked',
        body: 'Which branch?',
        url: '/development/PROJ-1',
        tag: 'PROJ-1:blocked',
      }),
    },
    waitUntil: (value: Promise<void>) => {
      pending = value;
    },
  });
  await pending;

  expect(showNotification).toHaveBeenCalledWith('PROJ-1 · Blocked', {
    body: 'Which branch?',
    tag: 'PROJ-1:blocked',
    icon: '/pwa/notification-icon.png',
    data: { url: '/development/PROJ-1' },
  });
});

it('keeps project URLs out of notification navigation', async () => {
  const { dispatch, openWindow } = notificationWorker();

  await dispatch('/projects/chat-1');
  expect(openWindow).not.toHaveBeenCalled();
});

it("keeps the offline page's resume check no laxer than the app's", () => {
  const offlinePage: (page: unknown) => string = runInNewContext(`(${safePage})`, {
    location: { origin },
    URL,
  });

  const kept = ['/', '/chat/local-1', '/chat/remote-2?diff=branch', '/development/PROJ-12'];

  const refused = [
    '//evil.example/chat',
    'https://evil.example/',
    '/chat\\back',
    '/chat\u0000',
    '/api/conversations',
    '/auth/login',
    `/${'a'.repeat(4095)}`,
    '/api/auth/linked?next=/chat/local-1',
  ];

  for (const page of kept) expect([offlinePage(page), resumePage(page)]).toEqual([page, page]);

  for (const page of refused) expect(offlinePage(page)).toBe('/');

  for (const page of [...kept, ...refused])
    if (resumePage(page) === '/') expect(offlinePage(page)).toBe('/');
});

type Head = { framed?: boolean; loadedBefore?: boolean };

// The head script runs in a context of its own, on the real clock, even where a test froze this one.
const now = () => runInNewContext('Date.now()') as number;

const runHead = (
  window: Record<string, unknown>,
  { framed = false, loadedBefore = false }: Head,
) => {
  const document = {
    adoptedStyleSheets: [] as { css: string }[],
    documentElement: { dataset: {} as Record<string, string> },
  };

  const stored = new Map(loadedBefore ? [['visor:loaded', '1']] : []);

  const sessionStorage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  };

  window.top = framed ? {} : window;

  class CSSStyleSheet {
    css = '';
    replaceSync(css: string) {
      this.css = css;
    }
  }

  const context = { window, document, CSSStyleSheet, sessionStorage };

  // The head runs again on some navigations.
  runInNewContext(launchIntroScript, context);
  runInNewContext(launchIntroScript, context);

  return {
    sheets: document.adoptedStyleSheets.map((sheet) => sheet.css),
    quiet: 'quietStart' in document.documentElement.dataset,
  };
};

const desktopHead = (window: Record<string, unknown>, framed = false) =>
  runHead(window, { framed }).sheets;

it('shows the launch intro in the desktop window once, and not in a tab', () => {
  const [sheet, ...more] = desktopHead({ visorDesktop: {}, __visorLaunchShown: now() });

  expect(more).toEqual([]);
  expect(sheet).toStartWith('@media (prefers-reduced-motion: no-preference){');
  expect(sheet).toContain(`.launch-intro{position:fixed;inset:0;z-index:200;display:grid`);
  expect(sheet).toContain(`background:var(--panel,${LAUNCH_BACKGROUND})`);

  // The clock can tick between the launch and the head running, so the fade starts a moment sooner.
  const fade = Number(/launch-intro-out 200ms ease-out (\d+)ms forwards/.exec(sheet ?? '')?.[1]);

  expect(fade).toBeLessThanOrEqual(INTRO_MS);
  expect(fade).toBeGreaterThan(INTRO_MS - 100);
  expect(desktopHead({})).toEqual([]);
});

// The window plays the intro on its own page while the backend starts, so the app's carries on.
it("carries on from the window's launch page, and plays none once that has played", () => {
  const [sheet] = desktopHead({ visorDesktop: {}, __visorLaunchShown: now() - 400 });
  const fade = Number(/launch-intro-out 200ms ease-out (\d+)ms/.exec(sheet ?? '')?.[1]);
  const eye = Number(/launch-intro-eye \d+ms step-end (-\d+)ms both/.exec(sheet ?? '')?.[1]);

  expect(fade).toBeLessThanOrEqual(INTRO_MS - 400);
  expect(fade).toBeGreaterThan(INTRO_MS - 500);
  expect(eye).toBe(fade - INTRO_MS);
  expect(desktopHead({ visorDesktop: {}, __visorLaunchShown: now() - INTRO_MS })).toEqual([]);
});

// Only the page the window launched with is told when its intro began.
it('plays no intro on switching to another instance, in the window or a frame', () => {
  expect(desktopHead({ visorDesktop: {} })).toEqual([]);
  expect(desktopHead({}, true)).toEqual(['.launch-intro{display:none!important}']);
});

// The loading screen keeps Sentinel only for a launch; a switch shows just the theme.
it('hides Sentinel while loading after a switch or a switch back, and shows it on launch', () => {
  const launch = { visorDesktop: {}, __visorLaunchShown: now() - 400 };

  expect(runHead({ ...launch }, {}).quiet).toBe(false);
  expect(runHead({ ...launch }, { loadedBefore: true }).quiet).toBe(true);
  expect(runHead({ visorDesktop: {} }, {}).quiet).toBe(true);
  expect(runHead({}, { framed: true }).quiet).toBe(true);
  // A browser tab never switches, so it keeps Sentinel.
  expect(runHead({}, { loadedBefore: true }).quiet).toBe(false);
});

it('plays only the launch intro eye scan, with Sentinel whole from the first frame', () => {
  const shown = INTRO_MS;
  const eye = /@keyframes launch-intro-eye\{(.*)\}$/.exec(launchIntroCss)?.[1] ?? '';

  const stops = [...eye.matchAll(/([\d.]+)%\{opacity:(\d)/g)].map(([, at, lit]) => [
    Number(at),
    lit,
  ]);

  expect(launchIntroCss).toContain(`launch-intro-eye ${shown}ms step-end both`);
  expect(launchIntroCss).toContain(`launch-intro-out 200ms ease-out ${shown}ms forwards`);
  expect(launchIntroCss).toContain('@media (prefers-reduced-motion: no-preference)');
  // The eye starts dark and lights a tenth of a second in.
  expect(stops[0]).toEqual([0, '0']);
  expect(stops[1]?.[0]).toBeCloseTo((100 / shown) * 100, 2);
  expect(stops[1]?.[1]).toBe('1');
});
