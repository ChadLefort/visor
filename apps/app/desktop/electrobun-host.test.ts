import { expect, mock, test } from 'bun:test';

import { linkedSignInPage } from '@visor/shared/link';

import type { DesktopApplication } from '../src/desktop/host';

// A stand-in for Electrobun's native side: what the window loads, the rules it navigates by, and
// the events the page and native code send it.
type FakeView = {
  id: number;
  isRemoved: boolean;
  loads: string[];
  rules: string[][];
  html: string[];
  handlers: Map<string, ((event: unknown) => void)[]>;
};

const events = new Map<string, ((event: unknown) => void)[]>();
const external: string[] = [];
const menus: unknown[] = [];
const messageBoxes: unknown[] = [];

const windows: {
  options: Record<string, unknown>;
  webview: FakeView;
  handlers: Map<string, ((event: unknown) => void)[]>;
}[] = [];

const createdHandlers = new Set<(view: unknown) => void>();

const emit = (
  handlers: Map<string, ((event: unknown) => void)[]>,
  name: string,
  event: unknown,
) => {
  for (const handler of handlers.get(name) ?? []) handler(event);
};

const listen =
  (handlers: Map<string, ((event: unknown) => void)[]>) =>
  (name: string, handler: (event: unknown) => void) => {
    handlers.set(name, [...(handlers.get(name) ?? []), handler]);
  };

class BrowserWindow {
  ptr = null;
  webview: FakeView & Record<string, unknown>;
  handlers = new Map<string, ((event: unknown) => void)[]>();
  on = listen(this.handlers);

  constructor(options: Record<string, unknown>) {
    const view: FakeView = {
      id: windows.length + 1,
      isRemoved: false,
      loads: [],
      rules: [],
      html: [],
      handlers: new Map(),
    };

    this.webview = Object.assign(view, {
      on: listen(view.handlers),
      loadURL: (url: string) => view.loads.push(url),
      loadHTML: (html: string) => view.html.push(html),
      setNavigationRules: (rules: string[]) => view.rules.push(rules),
      executeJavascript: () => {},
    });
    windows.push({ options, webview: view, handlers: this.handlers });
  }

  setWindowButtonPosition() {}
  unminimize() {}
  show() {}
  activate() {}
  hide() {}
  isFullScreen() {
    return false;
  }
  setFullScreen() {}
}

mock.module('electrobun/main', () => ({
  default: { events: { on: listen(events), off: () => {} } },
  ApplicationMenu: { setApplicationMenu: (menu: unknown) => menus.push(menu), on: () => {} },
  BrowserWindow,
  BrowserView: {
    on: (_name: 'created', handler: (view: unknown) => void) => {
      createdHandlers.add(handler);

      return () => createdHandlers.delete(handler);
    },
  },
  Session: { fromPartition: () => ({ clearStorageData: () => {} }) },
  Utils: {
    quit: () => true,
    openExternal: (url: string) => external.push(url) > 0,
    showMessageBox: async (box: unknown) => {
      messageBoxes.push(box);

      return {};
    },
  },
}));

const { createElectrobunHost } = await import('./electrobun-host');
const { attachDesktopHost } = await import('../src/desktop/host');

const origin = 'http://127.0.0.1:3141';
const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
const server = { name: 'Server', url: 'https://server.example.com:3443' };

const application = (): DesktopApplication => ({
  origin,
  claimSession: async () => ({ claim: 'a'.repeat(64) }),
  rejectNewRequests: () => {},
  close: async () => {},
});

// The page's bridge token, as the preload hands it to this computer's page.
const homeToken = (options: Record<string, unknown>) => {
  const preload = String(options.preload);
  const token = /home \? "([a-f0-9]{64})"/.exec(preload)?.[1];

  if (!token) throw new Error('The preload carries no bridge token.');

  return token;
};

// The macOS host hears a page load as dom-ready and Linux's as did-navigate, so the fake sends both.
const loaded = (view: FakeView, url: string) => {
  emit(view.handlers, 'dom-ready', { data: { detail: url } });
  emit(view.handlers, 'did-navigate', { data: { detail: url } });
};

const switchTo = (view: FakeView, token: string, url: string) =>
  emit(events, `host-message-${view.id}`, {
    data: { detail: { token, kind: 'switch', payload: url } },
  });

// The ways the window comes up: a cold start shows the launch page before the backend answers;
// with the backend already running, it can answer before the launch page has even loaded.
const launches = {
  'a cold start': async (view: FakeView, start: () => void) => {
    loaded(view, 'about:blank');
    start();
  },
  'a backend already running': async (_view: FakeView, start: () => void) => {
    start();
  },
  // The window hidden and shown again from the Dock, then the page reloaded, keep what it had.
  'a reopen from the Dock and a reload': async (view: FakeView, start: () => void) => {
    start();
    await Promise.resolve();
    loaded(view, `${origin}/`);
    emit(events, 'reopen', {});
  },
};

test.each(Object.entries(launches))(
  'after %s, the window switches to each instance and back home',
  async (_name, launch) => {
    const { promise, resolve } = Promise.withResolvers<DesktopApplication>();

    attachDesktopHost(
      { setup: { origin, instances: [tower, server] }, application: promise },
      createElectrobunHost(),
    );

    const { options, webview } = windows.at(-1) ?? { options: {}, webview: undefined };

    if (!webview) throw new Error('No window opened.');

    await launch(webview, () => resolve(application()));
    await promise;
    await Promise.resolve();
    loaded(webview, `${origin}/`);

    const token = homeToken(options);

    switchTo(webview, token, tower.url);
    switchTo(webview, token, server.url);

    expect(webview.loads).toEqual([`${origin}/`, `${tower.url}/`, `${server.url}/`]);
    // The rules the app's page navigates by name every instance.
    expect(webview.rules.at(-1)).toEqual([
      '^*',
      `${origin}/*`,
      `${tower.url}/*`,
      `${server.url}/*`,
    ]);
  },
);

test("a new window for this Mac's or an instance's page loads here, and what the API serves or another site opens in the browser", async () => {
  attachDesktopHost(
    { setup: { origin, instances: [tower] }, application: Promise.resolve(application()) },
    createElectrobunHost(),
  );

  const webview = windows.at(-1)?.webview;

  if (!webview) throw new Error('No window opened.');

  await Promise.resolve();

  const before = webview.loads.length;
  const artifact = `${origin}/api/tickets/PROJ-1/artifacts/report`;

  external.length = 0;

  for (const url of [
    `${origin}/chat/abc`,
    `${tower.url}/settings`,
    artifact,
    `${origin}/api/uploads/upload-1`,
    `${tower.url}/api/tickets/PROJ-1/artifacts/report`,
    'https://example.com/page',
  ])
    emit(events, `new-window-open-${webview.id}`, { data: { detail: { url } } });

  expect(webview.loads.slice(before)).toEqual([`${origin}/chat/abc`, `${tower.url}/settings`]);
  expect(external).toEqual([
    artifact,
    `${origin}/api/uploads/upload-1`,
    `${tower.url}/api/tickets/PROJ-1/artifacts/report`,
    'https://example.com/page',
  ]);
});

test("a switch to an instance's one-time sign-in loads in the window, and no other API page does", async () => {
  attachDesktopHost(
    { setup: { origin, instances: [tower] }, application: Promise.resolve(application()) },
    createElectrobunHost(),
  );

  const { options, webview } = windows.at(-1) ?? { options: {}, webview: undefined };

  if (!webview) throw new Error('No window opened.');

  await Promise.resolve();
  loaded(webview, `${origin}/`);

  const before = webview.loads.length;
  const signIn = linkedSignInPage('c'.repeat(43), '/chat/abc');

  external.length = 0;

  for (const page of [signIn, '/api/tickets/PROJ-1/artifacts/report'])
    emit(events, `host-message-${webview.id}`, {
      data: {
        detail: { token: homeToken(options), kind: 'switch', payload: { url: tower.url, page } },
      },
    });

  // An artifact named as the page to open is dropped for the instance's home, never shown here.
  expect(webview.loads.slice(before)).toEqual([`${tower.url}${signIn}`, `${tower.url}/`]);
  expect(external).toEqual([]);
});

const checkDetail = (nonce: string) =>
  JSON.stringify({ url: `${origin}/api/pane-check/${nonce}`, allowed: true });

test('a view that tries a check address reaches the backend with the partition it was made with', async () => {
  const seen: unknown[] = [];

  const ready = Promise.resolve({
    ...application(),
    paneSeen: async (report: unknown) => {
      seen.push(report);
    },
  });

  attachDesktopHost({ setup: { origin }, application: ready }, createElectrobunHost());

  const opened = windows.at(-1);

  if (!opened) throw new Error('No window opened.');

  const pane = { id: 40, partition: 'persist:visor-_general', handlers: new Map() };

  for (const handler of createdHandlers) handler({ ...pane, on: listen(pane.handlers) });

  emit(pane.handlers, 'will-navigate', { data: { detail: checkDetail('b'.repeat(32)) } });
  emit(opened.webview.handlers, 'will-navigate', {
    data: { detail: checkDetail('c'.repeat(32)) },
  });
  await ready;
  await Bun.sleep(0);

  expect(seen).toEqual([
    { nonce: 'b'.repeat(32), view: 40, partition: 'persist:visor-_general' },
    { nonce: 'c'.repeat(32), view: opened.webview.id, partition: null },
  ]);

  emit(opened.handlers, 'close', {});

  const later = { id: 41, partition: 'persist:visor-_general', handlers: new Map() };

  for (const handler of createdHandlers) handler({ ...later, on: listen(later.handlers) });

  emit(later.handlers, 'will-navigate', { data: { detail: checkDetail('d'.repeat(32)) } });
  await Bun.sleep(0);
  expect(seen).toHaveLength(2);
});

// The labels the Go menu lists after its pages: This Mac, then each instance.
const menuInstances = () =>
  [...JSON.stringify(menus.at(-1)).matchAll(/"label":"([^"]+)","action":"instance:/g)].map(
    ([, label]) => label,
  );

// A window that opened with `instances` on `platform`, and what tells it the group changed.
const openFollowing = async (instances: (typeof tower)[], platform: NodeJS.Platform) => {
  let follow: (list: { name?: string; instances: (typeof tower)[] }) => void = () => {};

  attachDesktopHost(
    {
      setup: { origin, instances },
      application: Promise.resolve({
        ...application(),
        followInstances: (changed) => {
          follow = changed;
        },
      }),
    },
    createElectrobunHost(platform),
  );

  const { options, webview } = windows.at(-1) ?? { options: {}, webview: undefined };

  if (!webview) throw new Error('No window opened.');

  await Bun.sleep(0);
  loaded(webview, `${origin}/`);
  messageBoxes.length = 0;
  external.length = 0;

  return {
    token: homeToken(options),
    webview,
    follow: (list: Parameters<typeof follow>[0]) => follow(list),
  };
};

const openLink = (view: FakeView, url: string) =>
  emit(events, `new-window-open-${view.id}`, { data: { detail: { url } } });

const joined = { name: 'Mac M1', url: 'https://visor-m1.local:3141' };

const reopenNotice = expect.objectContaining({
  message: 'Quit and reopen Visor to open Mac M1 in this window.',
  detail: 'It joined after this window opened.',
});

test('on macOS an instance that joins is listed, but the window asks to reopen rather than show its page without a bridge', async () => {
  const { token, webview, follow } = await openFollowing([tower], 'darwin');

  follow({ name: 'Studio', instances: [tower, joined] });
  await Bun.sleep(0);

  expect(menuInstances()).toEqual(['Studio', 'Tower', 'Mac M1']);
  // The window's preload on macOS bridges only the instances it opened with.
  expect(webview.rules.at(-1)).toEqual(['^*', `${origin}/*`, `${tower.url}/*`]);

  const before = webview.loads.length;

  openLink(webview, `${joined.url}/chat/abc`);
  switchTo(webview, token, joined.url);

  expect(webview.loads.slice(before)).toEqual([]);
  expect(external).toEqual([]);
  // One notice at a time, however often the owner asks.
  expect(messageBoxes).toEqual([reopenNotice]);
});

test('on Linux an instance that joins loads in the window, since its page scripts follow the list', async () => {
  const { token, webview, follow } = await openFollowing([tower], 'linux');

  follow({ instances: [tower, joined] });
  await Bun.sleep(0);

  expect(webview.rules.at(-1)).toEqual(['^*', `${origin}/*`, `${tower.url}/*`, `${joined.url}/*`]);

  const before = webview.loads.length;

  openLink(webview, `${joined.url}/chat/abc`);
  switchTo(webview, token, joined.url);

  expect(webview.loads.slice(before)).toEqual([`${joined.url}/chat/abc`, `${joined.url}/`]);
  expect(messageBoxes).toEqual([]);
});

const willNavigate = (view: FakeView, url: string, allowed: boolean) =>
  emit(view.handlers, 'will-navigate', { data: { detail: JSON.stringify({ url, allowed }) } });

test('on macOS a plain link to an instance that joined, which the rules stop, gets the same notice', async () => {
  const { webview, follow } = await openFollowing([tower], 'darwin');

  follow({ instances: [tower, joined] });
  await Bun.sleep(0);

  // Allowed navigations, unlisted sites and instances the window bridges stay as they were.
  for (const [url, allowed] of [
    [`${joined.url}/chat/abc`, true],
    ['https://evil.invalid/', false],
    [`${tower.url}/chat/abc`, false],
  ] as const) {
    willNavigate(webview, url, allowed);
    await Bun.sleep(0);
  }

  expect(messageBoxes).toEqual([]);

  willNavigate(webview, `${joined.url}/chat/abc`, false);
  expect(messageBoxes).toEqual([reopenNotice]);
});

test.each(['darwin', 'linux'] as const)(
  'on %s the window comes home from an instance that leaves, though a link opened it, and its pages open in the browser after',
  async (platform) => {
    const { token, webview, follow } = await openFollowing([tower, server], platform);
    const before = webview.loads.length;

    openLink(webview, `${tower.url}/chat/abc`);
    loaded(webview, `${tower.url}/chat/abc`);
    follow({ instances: [server] });
    await Bun.sleep(0);

    expect(webview.loads.slice(before)).toEqual([`${tower.url}/chat/abc`, `${origin}/`]);
    expect(menuInstances()).toEqual(['This Mac', 'Server']);
    expect(webview.rules.at(-1)).toEqual(['^*', `${origin}/*`, `${server.url}/*`]);

    const after = webview.loads.length;

    switchTo(webview, token, tower.url);
    openLink(webview, `${tower.url}/chat/abc`);
    expect(webview.loads).toHaveLength(after);
    expect(external).toEqual([`${tower.url}/chat/abc`]);
  },
);
