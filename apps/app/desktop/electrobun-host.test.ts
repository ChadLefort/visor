import { beforeEach, expect, mock, test } from 'bun:test';

import { linkedSignInPage } from '@visor/shared/link/link';

import { applicationFixture } from '../src/desktop/application.fixture';
import type { DesktopApplication } from '../src/desktop/host';

type FakeView = {
  id: number;
  isRemoved: boolean;
  loads: string[];
  rules: string[][];
  html: string[];
  scripts: string[];
  handlers: Map<string, ((event: unknown) => void)[]>;
  ruleWaiters: (() => void)[];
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

beforeEach(() => {
  events.clear();
  createdHandlers.clear();

  for (const list of [external, menus, messageBoxes, windows]) list.length = 0;
});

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
  id = windows.length + 1;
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
      scripts: [],
      handlers: new Map(),
      ruleWaiters: [],
    };

    this.webview = Object.assign(view, {
      on: listen(view.handlers),
      loadURL: (url: string) => view.loads.push(url),
      loadHTML: (html: string) => view.html.push(html),
      setNavigationRules: (rules: string[]) => {
        view.rules.push(rules);

        for (const resolve of view.ruleWaiters.splice(0)) resolve();
      },
      executeJavascript: (script: string) => view.scripts.push(script),
    });
    windows.push({ options, webview: view, handlers: this.handlers });
  }

  setWindowButtonPosition() {}
  maximize() {}
  unminimize() {}
  show() {}
  activate() {}
  hide() {}
  isFullScreen() {
    return false;
  }
  setFullScreen() {}
}

await mock.module('electrobun/main', () => ({
  default: { events: { on: listen(events), off: () => {} } },
  ApplicationMenu: { setApplicationMenu: (menu: unknown) => menus.push(menu), on: () => {} },
  BrowserWindow,
  BrowserView: {
    on: (_name: 'created', handler: (view: unknown) => void) => {
      createdHandlers.add(handler);

      return () => createdHandlers.delete(handler);
    },
  },
  Screen: {},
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

const savers = {
  saveWindowLook: async () => {},
  saveLaunchColors: async () => {},
  saveEditorPreferences: async () => {},
};

const application = () =>
  applicationFixture({ origin, claimSession: async () => ({ claim: 'a'.repeat(64) }) });

const homeToken = (options: Record<string, unknown>) => {
  const preload = String(options.preload);
  const token = /isHome \? "([a-f0-9]{64})"/.exec(preload)?.[1];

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

const launches = {
  'a cold start': async (view: FakeView, start: () => void) => {
    loaded(view, 'about:blank');
    start();
  },
  'a backend already running': async (_view: FakeView, start: () => void) => {
    start();
  },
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
      { setup: { origin, instances: [tower, server], ...savers }, application: promise },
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
    {
      setup: { origin, instances: [tower], ...savers },
      application: Promise.resolve(application()),
    },
    createElectrobunHost(),
  );

  const webview = windows.at(-1)?.webview;

  if (!webview) throw new Error('No window opened.');

  await Promise.resolve();

  const before = webview.loads.length;
  const artifact = `${origin}/api/tickets/PROJ-1/artifacts/report`;

  for (const url of [
    `${origin}/chat/abc`,
    `${tower.url}/settings`,
    artifact,
    `${origin}/api/uploads/upload-1`,
    `${tower.url}/api/tickets/PROJ-1/artifacts/report`,
    'https://example.com/page',
  ]) {
    emit(events, `new-window-open-${webview.id}`, { data: { detail: { url } } });
  }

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
    {
      setup: { origin, instances: [tower], ...savers },
      application: Promise.resolve(application()),
    },
    createElectrobunHost(),
  );

  const { options, webview } = windows.at(-1) ?? { options: {}, webview: undefined };

  if (!webview) throw new Error('No window opened.');

  await Promise.resolve();
  loaded(webview, `${origin}/`);

  const before = webview.loads.length;
  const signIn = linkedSignInPage('c'.repeat(43), '/chat/abc');

  for (const page of [signIn, '/api/tickets/PROJ-1/artifacts/report']) {
    emit(events, `host-message-${webview.id}`, {
      data: {
        detail: { token: homeToken(options), kind: 'switch', payload: { url: tower.url, page } },
      },
    });
  }

  expect(webview.loads.slice(before)).toEqual([`${tower.url}${signIn}`, `${tower.url}/`]);
  expect(external).toEqual([]);
});

const checkDetail = (nonce: string) =>
  JSON.stringify({ url: `${origin}/api/pane-check/${nonce}`, allowed: true });

test('a view that tries a check address reaches the backend with the partition it was made with', async () => {
  const seen: unknown[] = [];

  const bothSeen = Promise.withResolvers<void>();

  const ready = Promise.resolve({
    ...application(),
    paneSeen: async (report: unknown) => {
      seen.push(report);

      if (seen.length === 2) bothSeen.resolve();
    },
  });

  attachDesktopHost({ setup: { origin, ...savers }, application: ready }, createElectrobunHost());

  const opened = windows.at(-1);

  if (!opened) throw new Error('No window opened.');

  const pane = { id: 40, partition: 'persist:visor-_general', handlers: new Map() };

  for (const handler of createdHandlers) handler({ ...pane, on: listen(pane.handlers) });

  emit(pane.handlers, 'will-navigate', { data: { detail: checkDetail('b'.repeat(32)) } });
  emit(opened.webview.handlers, 'will-navigate', {
    data: { detail: checkDetail('c'.repeat(32)) },
  });
  await bothSeen.promise;

  expect(seen).toEqual([
    { nonce: 'b'.repeat(32), view: 40, partition: 'persist:visor-_general' },
    { nonce: 'c'.repeat(32), view: opened.webview.id, partition: null },
  ]);

  emit(opened.handlers, 'close', {});

  const later = { id: 41, partition: 'persist:visor-_general', handlers: new Map() };

  for (const handler of createdHandlers) handler({ ...later, on: listen(later.handlers) });

  emit(later.handlers, 'will-navigate', { data: { detail: checkDetail('d'.repeat(32)) } });
  // oxlint-disable-next-line visor/test-sleeps -- proves a closed window reports nothing, and no event marks an absence
  await Bun.sleep(0);
  expect(seen).toHaveLength(2);
});

const menuInstances = () =>
  [...JSON.stringify(menus.at(-1)).matchAll(/"label":"([^"]+)","action":"instance:/g)].map(
    ([, label]) => label,
  );

type Follow = (list: { name?: string; instances: (typeof tower)[] }) => void;

const openFollowing = async (instances: (typeof tower)[], platform: NodeJS.Platform) => {
  const followed = Promise.withResolvers<Follow>();

  attachDesktopHost(
    {
      setup: { origin, instances, ...savers },
      application: Promise.resolve({ ...application(), followInstances: followed.resolve }),
    },
    createElectrobunHost(platform),
  );

  const { options, webview } = windows.at(-1) ?? { options: {}, webview: undefined };

  if (!webview) throw new Error('No window opened.');

  const follow = await followed.promise;

  loaded(webview, `${origin}/`);

  return {
    token: homeToken(options),
    webview,
    follow: async (list: Parameters<Follow>[0]) => {
      const ruled = Promise.withResolvers<void>();

      webview.ruleWaiters.push(ruled.resolve);
      follow(list);
      await ruled.promise;
    },
  };
};

const openLink = (view: FakeView, url: string) =>
  emit(events, `new-window-open-${view.id}`, { data: { detail: { url } } });

const joined = { name: 'Mac M1', url: 'https://visor-m1.local:3141' };

test.each(['darwin', 'linux'] as const)(
  'on %s an instance that joins is listed, loads in the window and receives the bridge without restarting',
  async (platform) => {
    const { token, webview, follow } = await openFollowing([tower], platform);

    await follow({ name: 'Studio', instances: [tower, joined] });

    expect(menuInstances()).toEqual(['Studio', 'Tower', 'Mac M1']);
    expect(webview.rules.at(-1)).toEqual([
      '^*',
      `${origin}/*`,
      `${tower.url}/*`,
      `${joined.url}/*`,
    ]);

    const before = webview.loads.length;
    const beforeScripts = webview.scripts.length;

    openLink(webview, `${joined.url}/chat/abc`);
    emit(webview.handlers, 'did-commit-navigation', { data: { detail: `${joined.url}/chat/abc` } });
    loaded(webview, `${joined.url}/chat/abc`);
    switchTo(webview, token, joined.url);

    expect(webview.loads.slice(before)).toEqual([
      `${joined.url}/chat/abc`,
      `${joined.url}/chat/abc`,
    ]);

    const injected = webview.scripts.slice(beforeScripts);

    expect(injected.some((script) => script.includes('visorDesktop'))).toBe(true);
    expect(injected.every((script) => !script.includes(token))).toBe(true);
    expect(external).toEqual([]);
    expect(messageBoxes).toEqual([]);
  },
);

test('an artifact of an instance that joined never receives the bridge', async () => {
  const { webview, follow } = await openFollowing([tower], 'darwin');
  const artifact = `${joined.url}/api/tickets/PROJ-1/artifacts/report`;

  await follow({ name: 'Studio', instances: [tower, joined] });

  const before = webview.scripts.length;

  emit(webview.handlers, 'did-commit-navigation', { data: { detail: artifact } });
  loaded(webview, artifact);
  expect(webview.scripts.slice(before).join()).not.toContain('visorDesktop');
});

test.each(['darwin', 'linux'] as const)(
  'on %s the window comes home from an instance that leaves, though a link opened it, and its pages open in the browser after',
  async (platform) => {
    const { token, webview, follow } = await openFollowing([tower, server], platform);
    const before = webview.loads.length;

    openLink(webview, `${tower.url}/chat/abc`);
    loaded(webview, `${tower.url}/chat/abc`);
    await follow({ instances: [server] });

    expect(webview.loads.slice(before)).toEqual([`${tower.url}/chat/abc`, `${origin}/`]);
    expect(menuInstances()).toEqual(['This computer', 'Server']);
    expect(webview.rules.at(-1)).toEqual(['^*', `${origin}/*`, `${server.url}/*`]);

    const after = webview.loads.length;

    switchTo(webview, token, tower.url);
    openLink(webview, `${tower.url}/chat/abc`);
    expect(webview.loads).toHaveLength(after);
    expect(external).toEqual([`${tower.url}/chat/abc`]);
  },
);
