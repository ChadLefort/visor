import { expect, test } from 'bun:test';
import { createContext, runInContext, runInNewContext } from 'node:vm';

import { eventually } from '@visor/testing/eventually.fixture';

import { hostCapabilities } from './bridge.fixture';
import { createDesktopInteractions } from './interaction-host';
import { desktopInteractionPreload } from './interaction-preload';
import type { DesktopBrowserBridge } from './interactions';

const origin = 'http://127.0.0.1:54231';
const token = 'isolated-window-token';
const tokens = { home: token, switching: 'other-instance-token' };

type Options = Parameters<typeof createDesktopInteractions>[0];

const interactions = ({
  adapter,
  ...options
}: Partial<Omit<Options, 'adapter'>> & { adapter?: Partial<Options['adapter']> }) =>
  createDesktopInteractions({
    origin,
    tokens,
    isOwnedView: () => true,
    execute: () => {},
    instances: () => [],
    ...options,
    adapter: {
      open: () => {},
      openExternal: () => {},
      restartBackend: () => {},
      stopBackend: () => {},
      quit: () => {},
      setLaunchColors: () => {},
      clearBrowser: () => {},
      chooseFolder: async () => undefined,
      ...adapter,
    },
  });

const askedForInstances = (messages: unknown[], sender = token) =>
  expect(messages.splice(0)).toEqual([
    { token: sender, kind: 'instances-request', payload: undefined },
  ]);

const notification = {
  title: 'Approval required',
  body: 'Review this stage.',
};

test("only this Mac's page shows notifications, and only ones that read as one", () => {
  const notified: unknown[] = [];
  const host = interactions({ adapter: { notify: (item) => notified.push(item) } });

  host.receive({ token: tokens.switching, kind: 'notify', payload: notification });
  host.receive({ token: 'forged', kind: 'notify', payload: notification });
  host.receive({ token, kind: 'notify', payload: { ...notification, title: '' } });
  expect(notified).toEqual([]);

  host.receive({ token, kind: 'notify', payload: notification });
  expect(notified).toEqual([notification]);
});

test('the bridge installs only in the exact top-level origin and signs its messages', () => {
  for (const [pageOrigin, topFrame] of [
    [origin, true],
    [`${origin}.evil.invalid`, true],
    [origin, false],
  ] as const) {
    const messages: unknown[] = [];

    const window: {
      top?: unknown;
      visorDesktop?: DesktopBrowserBridge;
      __electrobunSendToHost: (message: unknown) => void;
      __durableDesktopReceive?: (message: unknown) => void;
    } = { __electrobunSendToHost: (message) => messages.push(message) };

    window.top = topFrame ? window : {};
    runInNewContext(desktopInteractionPreload(origin, tokens, hostCapabilities()), {
      window,
      location: { origin: pageOrigin },
      self: { origin: pageOrigin },
    });

    if (pageOrigin !== origin || !topFrame) {
      expect(window.visorDesktop).toBeUndefined();
      expect(messages).toEqual([]);
      continue;
    }

    askedForInstances(messages);

    const bridge = window.visorDesktop;

    expect(bridge?.notify(notification)).toBe(true);
    expect(messages[0]).toMatchObject({ token, kind: 'notify' });
  }
});

test('another instance gets the bridge to switch back, but no notifications', () => {
  const tower = 'https://visor-tower.example.com';

  const instances = [
    { name: 'This Mac', url: origin },
    { name: 'Tower', url: tower },
  ];

  const messages: unknown[] = [];

  const window: {
    top?: unknown;
    visorDesktop?: DesktopBrowserBridge;
    __electrobunSendToHost: (message: unknown) => void;
  } = { __electrobunSendToHost: (message) => messages.push(message) };

  window.top = window;
  runInNewContext(desktopInteractionPreload(origin, tokens, hostCapabilities(), instances), {
    window,
    location: { origin: tower },
    self: { origin: tower },
  });
  askedForInstances(messages, tokens.switching);

  const bridge = window.visorDesktop;

  expect(bridge?.instances.map((instance) => instance.name)).toEqual(['This Mac', 'Tower']);
  expect(bridge?.capabilities.notifications).toBe(false);
  expect(bridge?.restartBackend).toBeUndefined();
  expect(bridge?.stopBackend).toBeUndefined();
  expect(bridge?.setLaunchColors).toBeUndefined();

  expect(bridge?.notify(notification)).toBe(false);

  bridge?.switchInstance(tower);
  bridge?.switchInstance('https://evil.invalid');
  bridge?.switchInstance(origin);
  expect(messages).toEqual([{ token: tokens.switching, kind: 'switch', payload: origin }]);

  bridge?.switchInstance(origin, '/settings/browser?setting=chromeEndpoint');
  expect(messages.at(-1)).toEqual({
    token: tokens.switching,
    kind: 'switch',
    payload: { url: origin, page: '/settings/browser?setting=chromeEndpoint' },
  });
});

test('the host opens only listed instances', () => {
  const opened: string[] = [];

  const host = interactions({
    instances: () => [{ name: 'Tower', url: 'https://visor-tower.example.com' }],
    adapter: { open: (url) => opened.push(url) },
  });

  for (const payload of ['https://evil.invalid', 'https://visor-tower.example.com', 42]) {
    host.receive({ token, kind: 'switch', payload });
  }

  host.receive({ token: 'forged', kind: 'switch', payload: 'https://visor-tower.example.com' });

  const tower = 'https://visor-tower.example.com';
  const claim = 'c'.repeat(43);

  host.receive({
    token,
    kind: 'switch',
    payload: { url: tower, page: `/api/auth/linked?claim=${claim}` },
  });
  host.receive({ token, kind: 'switch', payload: { url: tower, page: '/settings' } });
  host.receive({
    token,
    kind: 'switch',
    payload: { url: tower, page: `/api/auth/linked?claim=${claim}&next=%2Fchat%2Fchat-1` },
  });
  expect(opened).toEqual([
    `${tower}/`,
    `${tower}/api/auth/linked?claim=${claim}`,
    `${tower}/settings`,
    `${tower}/api/auth/linked?claim=${claim}&next=%2Fchat%2Fchat-1`,
  ]);
  host.receive({ token, kind: 'switch', payload: { url: tower, page: '/chat/chat-1' } });
  expect(opened.at(-1)).toBe(`${tower}/chat/chat-1`);
  host.receive({ token, kind: 'switch', payload: { url: tower, page: '/work/chat-2' } });
  expect(opened.at(-1)).toBe(`${tower}/work/chat-2`);
  host.receive({ token, kind: 'switch', payload: { url: tower, page: '//evil.example.com' } });
  expect(opened.at(-1)).toBe(`${tower}/`);
  host.receive({
    token,
    kind: 'switch',
    payload: { url: tower, page: `/api/auth/linked?claim=${claim}&next=%2F%2Fevil.example.com` },
  });
  expect(opened.at(-1)).toBe(`${tower}/`);
});

test('a Settings page goes along with only the setting it opens at, and nothing else does', () => {
  const opened: string[] = [];
  const tower = 'https://visor-tower.example.com';

  const host = interactions({
    instances: () => [{ name: 'Tower', url: tower }],
    adapter: { open: (url) => opened.push(url) },
  });

  const opens = (page: string) => {
    host.receive({ token: tokens.switching, kind: 'switch', payload: { url: tower, page } });

    return opened.at(-1)?.slice(tower.length);
  };

  expect(opens('/settings/browser?setting=chromeEndpoint')).toBe(
    '/settings/browser?setting=chromeEndpoint',
  );
  expect(opens('/settings/instances?setting=instances.name&next=%2F%2Fevil.example.com')).toBe(
    '/settings/instances?setting=instances.name',
  );
  expect(opens('/settings/browser?setting=%3Cscript%3E')).toBe('/settings/browser');

  for (const page of [
    'https://evil.example.com/settings/browser',
    '//evil.example.com/settings',
    '/settings/../api/settings',
    '/settings%2F..%2Fapi',
    '/settings/browser#setting',
    '/settingsx',
    '/settings/Browser',
    '/settings/browser/linked',
    String.raw`\settings\browser`,
  ]) {
    expect(opens(page)).toBe('/');
  }
});

test("only this Mac's page keeps launch colors, and only plain hex ones", () => {
  const kept: unknown[] = [];

  const host = interactions({
    adapter: { setLaunchColors: (colors) => kept.push(colors) },
  });

  const colors = {
    background: '#f4f5f8',
    text: '#1f2328',
    dim: '#8c959f',
    accent: '#7c3aed',
    dots: true,
  };

  host.receive({ token: tokens.switching, kind: 'launch-colors', payload: colors });
  host.receive({
    token,
    kind: 'launch-colors',
    payload: { ...colors, background: 'red;}</style><script>' },
  });
  expect(kept).toEqual([]);

  host.receive({ token, kind: 'launch-colors', payload: { ...colors, extra: true } });
  expect(kept).toEqual([colors]);
});

test("the bridge removes Electrobun's history overrides, which drop changes made with ⌘ held", () => {
  class History {
    pushState() {
      return 'browser';
    }

    replaceState() {
      return 'browser';
    }
  }

  const history = Object.assign(new History(), {
    pushState: () => 'dropped',
    replaceState: () => 'dropped',
  });

  const window: { top?: unknown; __electrobunSendToHost: () => void } = {
    __electrobunSendToHost: () => {},
  };

  window.top = window;
  runInNewContext(desktopInteractionPreload(origin, tokens, hostCapabilities()), {
    window,
    history,
    document: { addEventListener: () => {} },
    location: { origin },
    self: { origin },
  });

  expect(history.pushState()).toBe('browser');
  expect(history.replaceState()).toBe('browser');
});

test("only this instance's own page can clear its browser panes, and only their partitions", () => {
  const cleared: string[] = [];

  const host = interactions({
    adapter: { clearBrowser: (partition) => cleared.push(partition) },
  });

  host.receive({ token, kind: 'clear-browser', payload: 'persist:visor-proj-123' });
  host.receive({ token: tokens.switching, kind: 'clear-browser', payload: 'persist:visor-chat-1' });
  host.receive({ token, kind: 'clear-browser', payload: 'persist:default' });
  host.receive({ token, kind: 'clear-browser', payload: 'visor-proj-123' });
  host.receive({ token: 'forged', kind: 'clear-browser', payload: 'persist:visor-proj-124' });
  expect(cleared).toEqual(['persist:visor-proj-123']);
});

test("an opaque, sandboxed document at this Mac's address, like an artifact, gets no bridge", () => {
  const messages: unknown[] = [];

  const window: Record<string, unknown> = {
    __electrobunSendToHost: (message: unknown) => messages.push(message),
  };

  window.top = window;
  runInNewContext(
    desktopInteractionPreload(origin, tokens, hostCapabilities(), [
      { name: 'Tower', url: 'https://tower.example.com:3443' },
    ]),
    {
      window,
      location: { origin, href: `${origin}/api/tickets/PROJ-1/artifacts/report` },
      self: { origin: 'null' },
    },
  );

  expect(window.visorDesktop).toBeUndefined();
  expect(window.__durableDesktopReceive).toBeUndefined();
  expect(messages).toEqual([]);
});

test("only this Mac's page can ask to restart or stop its backend", () => {
  const messages: unknown[] = [];

  const window: {
    top?: unknown;
    visorDesktop?: DesktopBrowserBridge;
    __electrobunSendToHost: (message: unknown) => void;
  } = { __electrobunSendToHost: (message) => messages.push(message) };

  window.top = window;
  runInNewContext(
    desktopInteractionPreload(origin, tokens, hostCapabilities({ notifications: false })),
    {
      window,
      location: { origin },
      self: { origin },
    },
  );
  askedForInstances(messages);
  window.visorDesktop?.restartBackend?.();
  window.visorDesktop?.restartBackend?.({ confirm: false });
  window.visorDesktop?.stopBackend?.();
  expect(messages).toEqual([
    { token, kind: 'restart', payload: 'ask' },
    { token, kind: 'restart', payload: 'now' },
    { token, kind: 'stop', payload: undefined },
  ]);

  const restarts: boolean[] = [];
  let stops = 0;

  const host = interactions({
    adapter: {
      restartBackend: (now) => {
        restarts.push(now);
      },
      stopBackend: () => {
        stops += 1;
      },
    },
  });

  host.receive({ token: tokens.switching, kind: 'restart', payload: 'now' });
  host.receive({ token: 'forged', kind: 'restart', payload: 'now' });
  host.receive({ token: tokens.switching, kind: 'stop' });
  expect([restarts, stops]).toEqual([[], 0]);
  host.receive({ token, kind: 'restart', payload: 'ask' });
  host.receive({ token, kind: 'restart', payload: 'NOW' });
  host.receive({ token, kind: 'restart', payload: 'now' });
  host.receive({ token, kind: 'stop' });
  expect([restarts, stops]).toEqual([[false, false, true], 1]);
});

test('an app that draws its own window buttons lets every page it shows quit it', () => {
  const quitFrom = (windowControls: boolean) => {
    const messages: unknown[] = [];

    const window: {
      top?: unknown;
      visorDesktop?: DesktopBrowserBridge;
      __electrobunSendToHost: (message: unknown) => void;
    } = { __electrobunSendToHost: (message) => messages.push(message) };

    window.top = window;
    runInNewContext(
      desktopInteractionPreload(origin, tokens, hostCapabilities({ windowControls })),
      { window, location: { origin }, self: { origin } },
    );
    askedForInstances(messages);
    window.visorDesktop?.quit?.();

    return messages;
  };

  expect(quitFrom(true)).toEqual([{ token, kind: 'quit', payload: undefined }]);
  expect(quitFrom(false)).toEqual([]);

  let quits = 0;

  const host = interactions({
    adapter: {
      quit: () => {
        quits += 1;
      },
    },
  });

  host.receive({ token: 'forged', kind: 'quit' });
  expect(quits).toBe(0);
  host.receive({ token: tokens.switching, kind: 'quit' });
  expect(quits).toBe(1);
});

test('links to other sites go to the host, from a click or window.open, and Visor links stay', () => {
  const messages: unknown[] = [];
  const listeners: ((event: unknown) => void)[] = [];
  const opened: unknown[] = [];

  const window: Record<string, unknown> = {
    __electrobunSendToHost: (message: unknown) => messages.push(message),
    addEventListener: (_type: string, listener: (event: unknown) => void) =>
      listeners.push(listener),
    open: (url: unknown) => {
      opened.push(url);

      return 'window';
    },
  };

  window.top = window;
  runInNewContext(desktopInteractionPreload(origin, tokens, hostCapabilities()), {
    window,
    URL,
    location: { origin, href: `${origin}/chats` },
    self: { origin },
  });
  askedForInstances(messages);

  const click = (href: string, button = 0) => {
    let prevented = false;

    listeners[0]?.({
      button,
      defaultPrevented: false,
      target: { closest: () => ({ href }) },
      preventDefault: () => {
        prevented = true;
      },
    });

    return prevented;
  };

  expect(click('https://paperless.test/documents/21')).toBe(true);
  expect(click(`${origin}/todos`)).toBe(false);
  expect(click('https://paperless.test/other', 1)).toBe(false);
  expect((window.open as (url: string) => unknown)('https://github.com/x')).toBeNull();
  expect((window.open as (url: string) => unknown)('/settings')).toBe('window');
  expect(opened).toEqual(['/settings']);
  expect(messages).toEqual([
    { token, kind: 'external', payload: 'https://paperless.test/documents/21' },
    { token, kind: 'external', payload: 'https://github.com/x' },
  ]);
});

const bridgeFor = (
  capabilities: ReturnType<typeof hostCapabilities>,
  page = origin,
  instances: { name: string; url: string }[] = [],
) => {
  const messages: unknown[] = [];
  const listeners: Partial<Record<string, (event: unknown) => void>> = {};

  const window: Record<string, unknown> & { visorDesktop?: DesktopBrowserBridge } = {
    __electrobunSendToHost: (message: unknown) => messages.push(message),
    addEventListener: (type: string, listener: (event: unknown) => void) => {
      listeners[type] = listener;
    },
    open: () => 'window',
  };

  window.top = window;
  runInNewContext(desktopInteractionPreload(origin, tokens, capabilities, instances), {
    window,
    URL,
    location: { origin: page, href: `${page}/chats` },
    self: { origin: page },
    setTimeout: () => 0,
    clearTimeout: () => {},
  });
  messages.length = 0;

  const click = (
    link: { href: string; target?: string; download?: string },
    how: { button?: number; ctrlKey?: boolean; shiftKey?: boolean } = {},
  ) => {
    let prevented = false;

    listeners[how.button ? 'auxclick' : 'click']?.({
      button: 0,
      ...how,
      defaultPrevented: false,
      target: { closest: () => link },
      preventDefault: () => {
        prevented = true;
      },
    });

    return prevented;
  };

  return { messages, window, bridge: window.visorDesktop, click };
};

test('an app that never hears of new windows opens them itself, from a click or window.open', () => {
  const { messages, window, click } = bridgeFor(hostCapabilities({ popups: false }));

  expect(click({ href: `${origin}/api/artifact`, target: '_blank' })).toBe(true);
  expect(click({ href: `${origin}/api/file`, target: '_blank', download: 'a.txt' })).toBe(false);
  expect(click({ href: `${origin}/todos` })).toBe(false);
  expect((window.open as (url: string) => unknown)('/settings')).toBeNull();
  expect(messages).toEqual([
    { token, kind: 'new-window', payload: `${origin}/api/artifact` },
    { token, kind: 'new-window', payload: `${origin}/settings` },
  ]);

  const opened: string[] = [];
  const host = interactions({ adapter: { openExternal: (url) => opened.push(url) } });

  for (const message of messages) host.receive(message);

  host.receive({ token, kind: 'new-window', payload: 'file:///etc/passwd' });
  host.receive({ token: 'forged', kind: 'new-window', payload: `${origin}/settings` });
  expect(opened).toEqual([`${origin}/api/artifact`, `${origin}/settings`]);
});

test('a click that asks for a new window goes to an app that never hears of those, and stays elsewhere', () => {
  const page = { href: `${origin}/todos` };
  const windows = bridgeFor(hostCapabilities({ popups: false }));
  const mac = bridgeFor(hostCapabilities());

  for (const how of [{ ctrlKey: true }, { shiftKey: true }, { button: 1 }]) {
    expect(windows.click(page, how)).toBe(true);
    expect(windows.messages.splice(0)).toEqual([{ token, kind: 'new-window', payload: page.href }]);
    expect(mac.click(page, how)).toBe(false);
  }

  expect(windows.click({ ...page, download: '' }, { ctrlKey: true })).toBe(true);
  expect(windows.click(page, { button: 2 })).toBe(false);
  expect(mac.messages).toEqual([]);
});

test("the page offers a folder dialog and reports its agents only where the app can use them, and only from this computer's page", () => {
  const studio = { name: 'Studio', url: 'https://studio.example.com:3443' };
  const windows = hostCapabilities({ chooseFolder: false, pane: false, working: true });

  const elsewhere = bridgeFor(hostCapabilities()).bridge;

  expect(elsewhere?.capabilities.pane).toBe(true);
  expect(elsewhere?.chooseFolder).toBeDefined();
  expect(elsewhere?.setWorking).toBeUndefined();
  expect(bridgeFor(windows, studio.url, [studio]).bridge?.setWorking).toBeUndefined();

  const { bridge, messages } = bridgeFor(windows);

  expect(bridge?.capabilities.pane).toBe(false);
  expect(bridge?.chooseFolder).toBeUndefined();
  bridge?.setWorking?.(2);
  bridge?.setWorking?.(null);

  const counts: (number | undefined)[] = [];
  const host = interactions({ adapter: { setWorking: (count) => counts.push(count) } });

  for (const message of messages) host.receive(message);

  host.receive({ token, kind: 'working', payload: -1 });
  host.receive({ token: tokens.switching, kind: 'working', payload: 5 });
  expect(counts).toEqual([2, undefined]);
});

test('the host opens only http(s) links to other sites, for any listed instance but not a forged sender', () => {
  const opened: string[] = [];

  const host = interactions({
    adapter: { openExternal: (url) => opened.push(url) },
  });

  host.receive({ token, kind: 'external', payload: 'https://paperless.test/documents/21' });
  host.receive({ token: tokens.switching, kind: 'external', payload: 'https://github.com/x' });
  host.receive({ token: 'forged', kind: 'external', payload: 'https://evil.test' });
  host.receive({ token, kind: 'external', payload: 42 });

  for (const payload of [
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:secret@paperless.test/',
    `${origin}/settings`,
  ]) {
    host.receive({ token, kind: 'external', payload });
  }

  expect(opened).toEqual(['https://paperless.test/documents/21', 'https://github.com/x']);
});

test("the system's directory dialog answers only this Mac's page, each request with its own directory", async () => {
  const scripts: string[] = [];
  const picks = ['/Users/owner/homelab', undefined];
  let opened = 0;

  const host = interactions({
    execute: (script) => scripts.push(script),
    adapter: {
      chooseFolder: async () => {
        opened += 1;

        return picks.shift();
      },
    },
  });

  host.receive({ token: tokens.switching, kind: 'choose-folder', payload: { id: 1 } });
  host.receive({ token, kind: 'choose-folder', payload: { id: 'one' } });
  expect(opened).toBe(0);

  host.receive({ token, kind: 'choose-folder', payload: { id: 1 } });
  host.receive({ token, kind: 'choose-folder', payload: { id: 2 } });
  await eventually(() => scripts.length === 2);
  expect(opened).toBe(2);
  expect(scripts.find((script) => script.includes('"id":1'))).toContain(
    '"path":"/Users/owner/homelab"',
  );
  expect(scripts.find((script) => script.includes('"id":2'))).not.toContain('"path"');
});

test("this Mac's answers reach only a page still at this Mac's origin", async () => {
  const heard: { origin: string; message: unknown }[] = [];
  const location = { origin };
  const window: Record<string, unknown> = {};

  window.top = window;
  window.__durableDesktopReceive = (message: unknown) =>
    heard.push({ origin: location.origin, message });

  const page = createContext({ window, location, self: location });
  const scripts: string[] = [];

  const host = interactions({
    execute: (script) => {
      scripts.push(script);
      runInContext(script, page);
    },
    adapter: { chooseFolder: async () => '/home/owner/lab' },
  });

  host.receive({ token, kind: 'choose-folder', payload: { id: 1 } });
  await eventually(() => scripts.length === 1);
  location.origin = 'https://visor-tower.example.com';
  host.receive({ token, kind: 'choose-folder', payload: { id: 1 } });
  await eventually(() => scripts.length === 2);

  expect(heard).toEqual([
    { origin, message: { kind: 'choose-folder', id: 1, path: '/home/owner/lab' } },
  ]);
});

test("the page follows the instances the host lists now, and the host's own list decides every switch", async () => {
  const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
  const joined = { name: 'Mac M1', url: 'https://visor-m1.local:3141' };
  const evil = { name: 'Evil', url: 'https://evil.invalid' };
  let listed = [{ name: 'This Mac', url: origin }, tower];
  const opened: string[] = [];
  const pageOpened: unknown[] = [];
  const heard: string[][] = [];

  const window: Record<string, unknown> & { visorDesktop?: DesktopBrowserBridge } = {
    open: (url: unknown) => pageOpened.push(url),
  };

  const page = createContext({
    window,
    URL,
    location: { origin, href: `${origin}/` },
    self: { origin },
  });

  const host = interactions({
    execute: (script) => runInContext(script, page),
    instances: () => listed,
    adapter: { open: (url) => opened.push(url) },
  });

  window.top = window;
  window.__electrobunSendToHost = (message: unknown) => host.receive(message);
  runInContext(
    desktopInteractionPreload(origin, tokens, hostCapabilities({ notifications: false }), [
      { name: 'This Mac', url: origin },
    ]),
    page,
  );

  const bridge = window.visorDesktop;
  const names = () => bridge?.instances.map((instance) => instance.name);

  expect(names()).toEqual(['This Mac', 'Tower']);
  bridge?.onInstances((instances) => heard.push(instances.map((instance) => instance.name)));

  listed = [...listed, joined];
  host.instancesChanged();
  expect(heard).toEqual([['This Mac', 'Tower', 'Mac M1']]);
  expect(opened).toEqual([]);
  (window.open as (url: string) => unknown)(`${joined.url}/chat`);
  expect(pageOpened).toEqual([`${joined.url}/chat`]);
  bridge?.switchInstance(joined.url);
  expect(opened).toEqual([`${joined.url}/`]);

  (window.__durableDesktopReceive as (message: unknown) => void)({
    kind: 'instances',
    instances: [...listed, evil],
  });
  expect(names()).toContain('Evil');
  bridge?.switchInstance(evil.url);
  expect(opened).toEqual([`${joined.url}/`]);

  listed = listed.filter((instance) => instance !== joined);
  host.instancesChanged();
  expect(names()).toEqual(['This Mac', 'Tower']);
  expect(opened).toEqual([`${joined.url}/`, `${origin}/`]);
  host.receive({ token, kind: 'switch', payload: joined.url });
  expect(opened).toHaveLength(2);

  listed = listed.filter((instance) => instance !== tower);
  host.instancesChanged();
  expect(opened).toHaveLength(2);
});

test('remembers the last visited page per instance and ignores stale pre-commit reports', () => {
  const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
  const opened: string[] = [];

  const host = interactions({
    instances: () => [{ name: 'This Mac', url: origin }, tower],
    adapter: { open: (url) => opened.push(url) },
  });

  host.receive({ token, kind: 'page', payload: { origin, page: '/chat/mac-1' } });
  host.receive({ token, kind: 'switch', payload: tower.url });
  host.receive({
    token,
    kind: 'page',
    payload: { origin: tower.url, page: '/work/POISONED' },
  });
  host.navigated(`${tower.url}/`);
  host.receive({
    token: tokens.switching,
    kind: 'page',
    payload: { origin: tower.url, page: '/work/PROJ-42' },
  });
  host.receive({ token: tokens.switching, kind: 'switch', payload: origin });
  expect(opened.at(-1)).toBe(`${origin}/chat/mac-1`);

  const claim = 'a'.repeat(43);

  host.receive({
    token,
    kind: 'switch',
    payload: { url: tower.url, page: `/api/auth/linked?claim=${claim}` },
  });
  expect(opened.at(-1)).toBe(`${tower.url}/api/auth/linked?claim=${claim}&next=%2Fwork%2FPROJ-42`);

  host.receive({
    token,
    kind: 'switch',
    payload: { url: tower.url, page: `/api/auth/linked?claim=${claim}&next=%2Fchat%2Fexplicit` },
  });
  expect(opened.at(-1)).toBe(`${tower.url}/api/auth/linked?claim=${claim}&next=%2Fchat%2Fexplicit`);
});

test('the window comes home from an instance it reached by navigating, not only by a switch', () => {
  const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
  let listed = [{ name: 'This Mac', url: origin }, tower];
  const opened: string[] = [];

  const host = interactions({
    instances: () => listed,
    adapter: { open: (url) => opened.push(url) },
  });

  host.navigated(`${tower.url}/chat/abc`);
  listed = [{ name: 'This Mac', url: origin }];
  host.instancesChanged();
  expect(opened).toEqual([`${origin}/`]);

  listed = [{ name: 'This Mac', url: origin }, tower];
  host.navigated('about:blank');
  listed = [{ name: 'This Mac', url: origin }];
  host.instancesChanged();
  expect(opened).toHaveLength(1);
});

test('only the backend’s own page can ask to connect it to the network, and only where the app can', () => {
  const connectFrom = (connectNetwork: boolean, page = origin) => {
    const messages: unknown[] = [];

    const window: {
      top?: unknown;
      visorDesktop?: DesktopBrowserBridge;
      __electrobunSendToHost: (message: unknown) => void;
    } = { __electrobunSendToHost: (message) => messages.push(message) };

    window.top = window;
    runInNewContext(
      desktopInteractionPreload(origin, tokens, hostCapabilities({ connectNetwork }), [
        { name: 'Studio', url: 'https://studio.example' },
      ]),
      { window, location: { origin: page }, self: { origin: page } },
    );
    messages.length = 0;
    window.visorDesktop?.connectNetwork?.();

    return messages;
  };

  expect(connectFrom(true)).toEqual([{ token, kind: 'connect-network', payload: undefined }]);
  expect(connectFrom(false)).toEqual([]);
  expect(connectFrom(true, 'https://studio.example')).toEqual([]);

  let connects = 0;

  const host = interactions({
    adapter: {
      connectNetwork: () => {
        connects += 1;
      },
    },
  });

  host.receive({ token: tokens.switching, kind: 'connect-network' });
  host.receive({ token: 'forged', kind: 'connect-network' });
  expect(connects).toBe(0);
  host.receive({ token, kind: 'connect-network' });
  expect(connects).toBe(1);
});
