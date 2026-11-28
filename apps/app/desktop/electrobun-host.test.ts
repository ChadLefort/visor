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
  ApplicationMenu: { setApplicationMenu: () => {}, on: () => {} },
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
    showMessageBox: async () => ({}),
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

const loaded = (view: FakeView, url: string) =>
  emit(view.handlers, 'dom-ready', { data: { detail: url } });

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
