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
      activate: () => {},
      open: () => {},
      openExternal: () => {},
      placeButtons: () => {},
      setMenuKeys: () => {},
      setMenuViews: () => {},
      restartBackend: () => {},
      stopBackend: () => {},
      quit: () => {},
      windowLook: () => ({ opacity: 1, blur: 0 }),
      setWindowLook: () => {},
      setLaunchColors: () => {},
      clearBrowser: () => {},
      chooseFolder: async () => undefined,
      paneHost: async () => undefined,
      ...adapter,
    },
  });

const askedForInstances = (messages: unknown[], sender = token) =>
  expect(messages.splice(0)).toEqual([
    { token: sender, kind: 'instances-request', payload: undefined },
  ]);

const notification = {
  id: 'PROJ-123:approval:Implement:2',
  title: 'Approval required',
  body: 'Review this stage.',
  target: { path: '/work/PROJ-123' },
};

test('macOS permission actions and status checks stay on the trusted local page', async () => {
  const calls: unknown[] = [];
  const scripts: string[] = [];
  let reads = 0;
  let owned = true;

  const host = interactions({
    isOwnedView: () => owned,
    execute: (script) => scripts.push(script),
    adapter: {
      macPermission: async (action) => {
        calls.push(action);
      },
      notificationPermission: async () => {
        reads += 1;

        return 'granted';
      },
    },
  });

  for (const sender of ['forged', tokens.switching]) {
    host.receive({ token: sender, kind: 'mac-permission', payload: { id: 1, action: 'reveal' } });
    host.receive({ token: sender, kind: 'permission-status' });
  }

  host.receive({
    token,
    kind: 'mac-permission',
    payload: { id: 1, action: 'open', permission: '/bin/sh' },
  });
  expect(calls).toEqual([]);
  expect(reads).toBe(0);
  host.receive({
    token,
    kind: 'mac-permission',
    payload: { id: 2, action: 'open', permission: 'full-disk' },
  });
  host.receive({ token, kind: 'permission-status' });
  await eventually(() => scripts.length === 2);
  expect(calls).toEqual([{ id: 2, action: 'open', permission: 'full-disk' }]);
  expect(scripts.some((script) => script.includes('"kind":"mac-permission","id":2'))).toBe(true);
  expect(
    scripts.some((script) => script.includes('"kind":"permission-status","permission":"granted"')),
  ).toBe(true);
  owned = false;
  host.receive({ token, kind: 'mac-permission', payload: { id: 3, action: 'network' } });
  expect(calls).toHaveLength(1);
});

test('the Mac permission bridge returns action results and read-only notification status', async () => {
  const messages: unknown[] = [];

  const window: {
    top?: unknown;
    visorDesktop?: DesktopBrowserBridge;
    __electrobunSendToHost: (message: unknown) => void;
    __durableDesktopReceive?: (message: unknown) => void;
  } = { __electrobunSendToHost: (message) => messages.push(message) };

  window.top = window;
  runInNewContext(
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: true, windowLook: true, frame: true }),
    ),
    { window, location: { origin }, self: { origin }, setTimeout, clearTimeout },
  );
  askedForInstances(messages);

  const action = window.visorDesktop!.macPermission!({ action: 'reveal' });

  expect(messages[0]).toMatchObject({
    token,
    kind: 'mac-permission',
    payload: { id: 1, action: 'reveal' },
  });
  window.__durableDesktopReceive!({ kind: 'mac-permission', id: 1 });
  await action;

  const failed = window.visorDesktop!.macPermission!({
    action: 'open',
    permission: 'full-disk',
  });

  window.__durableDesktopReceive!({ kind: 'mac-permission', id: 2, error: 'Open failed' });
  await expect(failed).rejects.toThrow('Open failed');

  const status = window.visorDesktop!.notificationPermission!();

  expect(messages.at(-1)).toMatchObject({ token, kind: 'permission-status' });
  window.__durableDesktopReceive!({ kind: 'permission-status', permission: 'granted' });
  expect(await status).toBe('granted');
});

const fixture = () => {
  const notified: string[] = [];
  const dismissed: string[] = [];
  const scripts: string[] = [];
  let activations = 0;

  const host = interactions({
    execute: (script) => scripts.push(script),
    adapter: {
      notify: (item) => notified.push(item.id),
      dismiss: (id) => dismissed.push(id),
      requestPermission: async () => 'denied',
      activate: () => {
        activations += 1;
      },
    },
  });

  const send = (kind: string, payload?: unknown, sender = token) =>
    host.receive({ token: sender, kind, payload });

  return { host, send, notified, dismissed, scripts, activations: () => activations };
};

test('notification clicks open their page once, and the window clears the ones still showing', async () => {
  const f = fixture();

  f.send('notify', { ...notification, target: { path: 'https://evil.invalid' } });
  expect(f.notified).toEqual([]);

  f.send('notify', notification);
  f.send('notify', {
    ...notification,
    id: 'PROJ-124:blocked',
    target: { path: '/work/PROJ-124' },
  });
  f.host.clickNotification('PROJ-124:blocked');
  f.host.clickNotification('PROJ-124:blocked');
  expect(f.activations()).toBe(1);
  expect(f.scripts.at(-1)).toContain('"target":{"path":"/work/PROJ-124","id":"PROJ-124:blocked"}');

  f.send('dismiss', 'unrelated');
  f.send('dismiss', notification.id);
  expect(f.dismissed).toEqual([notification.id]);

  f.send('notify', notification);
  f.host.clear();
  expect(f.dismissed).toEqual([notification.id, notification.id]);

  const sent = f.scripts.length;

  f.send('permission');
  await eventually(() => f.scripts.length > sent);
  expect(f.scripts.at(-1)).toContain('"permission":"denied"');
});

test('a notice opens a page of this Visor, and nothing elsewhere or for a Rex pane', () => {
  const f = fixture();

  const reminder = {
    id: 'event:home-assistant:calendar.work|standup|1:2026-11-07T15:00:00.000Z',
    title: 'Standup in 15 min',
    body: '3:00 PM · Work · until 3:15 PM',
    target: { path: '/calendar?date=2026-11-07&home=calendar.work%7Cstandup%7C1' },
  };

  for (const path of [
    'https://evil.invalid/calendar?x',
    '//evil.invalid',
    String.raw`/\evil.invalid`,
    'calendar',
    '/rex/session/block',
  ]) {
    f.send('notify', { ...reminder, id: path, target: { path } });
  }

  f.send('notify', reminder);
  expect(f.notified).toEqual([reminder.id]);

  f.host.clickNotification(reminder.id);
  expect(f.scripts.at(-1)).toContain(
    '"target":{"path":"/calendar?date=2026-11-07&home=calendar.work%7Cstandup%7C1","id":',
  );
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
    runInNewContext(
      desktopInteractionPreload(
        origin,
        tokens,
        hostCapabilities({ notifications: true, windowLook: true, frame: true }),
      ),
      {
        window,
        location: { origin: pageOrigin },
        self: { origin: pageOrigin },
      },
    );

    if (pageOrigin !== origin || !topFrame) {
      expect(window.visorDesktop).toBeUndefined();
      expect(messages).toEqual([]);
      continue;
    }

    askedForInstances(messages);

    const targets: unknown[] = [];
    const bridge = window.visorDesktop;
    const unsubscribe = bridge?.onNavigate((target) => targets.push(target));

    expect(bridge?.notify(notification)).toBe(true);
    expect(messages[0]).toMatchObject({ token, kind: 'notify' });

    window.__durableDesktopReceive?.({ kind: 'navigate', target: { ticket: 'PROJ-123' } });
    unsubscribe?.();
    window.__durableDesktopReceive?.({ kind: 'navigate', target: { ticket: 'PROJ-123' } });
    expect(targets).toEqual([{ ticket: 'PROJ-123' }]);
  }
});

test('another instance gets the bridge to switch back, but no notifications', async () => {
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
  runInNewContext(
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: true, windowLook: true, frame: true }),
      instances,
    ),
    {
      window,
      location: { origin: tower },
      self: { origin: tower },
    },
  );
  askedForInstances(messages, tokens.switching);

  const bridge = window.visorDesktop;

  expect(bridge?.instances.map((instance) => instance.name)).toEqual(['This Mac', 'Tower']);
  expect(bridge?.capabilities.notifications).toBe(false);
  expect(bridge?.capabilities.frame).toBe(true);
  expect(bridge?.restartBackend).toBeUndefined();
  expect(bridge?.stopBackend).toBeUndefined();
  expect(bridge?.setWindowLook).toBeUndefined();
  expect(bridge?.setLaunchColors).toBeUndefined();
  expect(bridge?.notify(notification)).toBe(false);
  expect(await bridge?.requestNotificationPermission()).toBe('unavailable');

  bridge?.switchInstance(tower);
  bridge?.switchInstance('https://evil.invalid');
  bridge?.switchInstance(origin);
  expect(messages).toEqual([{ token: tokens.switching, kind: 'switch', payload: origin }]);

  bridge?.switchInstance(origin, '/settings/browser?setting=linkedBrowserPane');
  expect(messages.at(-1)).toEqual({
    token: tokens.switching,
    kind: 'switch',
    payload: { url: origin, page: '/settings/browser?setting=linkedBrowserPane' },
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
  host.receive({ token, kind: 'switch', payload: { url: tower, page: '/projects/chat-3' } });
  expect(opened.at(-1)).toBe(`${tower}/projects/chat-3`);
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

  expect(opens('/settings/browser?setting=linkedBrowserPane')).toBe(
    '/settings/browser?setting=linkedBrowserPane',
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

test("another instance's token only switches, even sent straight to the host", () => {
  const f = fixture();

  f.send('notify', notification, tokens.switching);
  f.send('permission', undefined, tokens.switching);
  expect(f.notified).toEqual([]);
  expect(f.scripts).toEqual([]);

  f.send('notify', notification);
  expect(f.notified).toEqual([notification.id]);
});

test('a linked instance’s notification clicked opens its page there, a reminder or fallback included', () => {
  const opened: string[] = [];
  const tower = 'https://visor-tower.example.com';

  const host = interactions({
    instances: () => [
      { name: 'This Mac', url: origin },
      { name: 'Tower', url: tower },
    ],
    adapter: { notify: () => {}, open: (url) => opened.push(url) },
  });

  const reminder = '/calendar?date=2026-11-07&home=calendar.work%7Cstandup%7C1';

  for (const [id, path] of [
    ['chat', '/chat/chat-9'],
    ['reminder', reminder],
    ['fallback', '/bot/heartbeat'],
  ] as const) {
    host.receive({
      token,
      kind: 'notify',
      payload: { ...notification, id, target: { path, instance: tower } },
    });
    host.clickNotification(id);
  }

  expect(opened).toEqual([`${tower}/chat/chat-9`, `${tower}${reminder}`, `${tower}/bot/heartbeat`]);
});

test('a notice swept away or clicked while another instance is shown reaches the home page once it’s back', () => {
  const opened: string[] = [];
  const scripts: string[] = [];
  const tower = 'https://visor-tower.example.com';

  const host = interactions({
    execute: (script) => scripts.push(script),
    instances: () => [
      { name: 'This Mac', url: origin },
      { name: 'Tower', url: tower },
    ],
    adapter: { notify: () => {}, open: (url) => opened.push(url) },
  });

  for (const id of ['a', 'b', 'c']) {
    host.receive({ token, kind: 'notify', payload: { ...notification, id } });
  }

  host.dismissedNotification('a');
  expect(scripts.at(-1)).toContain('"kind":"notices-done","ids":["a"]');

  host.receive({ token, kind: 'switch', payload: tower });
  host.dismissedNotification('b');
  host.clickNotification('c');
  host.dismissedNotification('unknown');

  const before = scripts.length;

  host.receive({ token, kind: 'instances-request' });
  expect(scripts.slice(before).at(-1)).toContain('"kind":"notices-done","ids":["b","c"]');
});

test('a notification clicked while another instance is shown comes home to its page', () => {
  const opened: string[] = [];
  const scripts: string[] = [];
  const tower = 'https://visor-tower.example.com';

  const host = interactions({
    execute: (script) => scripts.push(script),
    instances: () => [
      { name: 'This Mac', url: origin },
      { name: 'Tower', url: tower },
    ],
    adapter: {
      notify: () => {},
      open: (url) => opened.push(url),
    },
  });

  host.receive({ token, kind: 'notify', payload: notification });
  host.receive({ token, kind: 'switch', payload: tower });
  host.clickNotification(notification.id);

  expect(opened).toEqual([`${tower}/`, `${origin}/work/PROJ-123`]);
  expect(scripts).toEqual([]);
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
  runInNewContext(
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: true, windowLook: true, frame: true }),
    ),
    {
      window,
      history,
      document: { addEventListener: () => {} },
      location: { origin },
      self: { origin },
    },
  );

  expect(history.pushState()).toBe('browser');
  expect(history.replaceState()).toBe('browser');
});

test("any listed instance's page can move the window's buttons, only to known spots", () => {
  const placed: string[] = [];

  const host = interactions({
    adapter: { placeButtons: (spot) => placed.push(spot) },
  });

  host.receive({ token, kind: 'buttons', payload: 'rail' });
  host.receive({ token: tokens.switching, kind: 'buttons', payload: 'heading' });
  host.receive({ token, kind: 'buttons', payload: 'elsewhere' });
  host.receive({ token: 'forged', kind: 'buttons', payload: 'rail' });
  expect(placed).toEqual(['rail', 'heading']);
});

test("any listed instance's page can clear its browser panes, and only their partitions", () => {
  const cleared: string[] = [];

  const host = interactions({
    adapter: { clearBrowser: (partition) => cleared.push(partition) },
  });

  host.receive({ token, kind: 'clear-browser', payload: 'persist:visor-proj-123' });
  host.receive({ token: tokens.switching, kind: 'clear-browser', payload: 'persist:visor-chat-1' });
  host.receive({ token, kind: 'clear-browser', payload: 'persist:default' });
  host.receive({ token, kind: 'clear-browser', payload: 'visor-proj-123' });
  host.receive({ token: 'forged', kind: 'clear-browser', payload: 'persist:visor-proj-124' });
  expect(cleared).toEqual(['persist:visor-proj-123', 'persist:visor-chat-1']);
});

test("any listed instance's page can set the menus' keys, only to keys menus can take", () => {
  const set: unknown[] = [];

  const host = interactions({
    adapter: { setMenuKeys: (keys) => set.push(keys) },
  });

  host.receive({ token, kind: 'menu-keys', payload: { 'mac.new-chat': 'Mod+Shift+n' } });
  host.receive({ token: tokens.switching, kind: 'menu-keys', payload: { 'mac.back': '' } });
  host.receive({ token, kind: 'menu-keys', payload: { 'mac.new-chat': 'n' } });
  host.receive({ token, kind: 'menu-keys', payload: { 'visor-quit': 'Mod+q' } });
  host.receive({ token: 'forged', kind: 'menu-keys', payload: { 'mac.back': '' } });
  expect(set).toEqual([{ 'mac.new-chat': 'Mod+Shift+n' }, { 'mac.back': '' }]);
});

test("any listed instance's page sets the Go menu's views, only to views Visor has", () => {
  const set: unknown[] = [];

  const host = interactions({
    adapter: { setMenuViews: (views) => set.push(views) },
  });

  host.receive({ token, kind: 'menu-views', payload: ['chat', 'work'] });
  host.receive({ token: tokens.switching, kind: 'menu-views', payload: ['chat'] });
  host.receive({ token, kind: 'menu-views', payload: ['chat', 'elsewhere'] });
  host.receive({ token: 'forged', kind: 'menu-views', payload: ['chat'] });
  expect(set).toEqual([['chat', 'work'], ['chat']]);
});

test("any listed instance's page learns the window's look, and only this Mac's page changes it", () => {
  const scripts: string[] = [];
  const looks: unknown[] = [];
  let current = { opacity: 1, blur: 0 };

  const host = interactions({
    execute: (script) => scripts.push(script),
    adapter: {
      windowLook: () => current,
      setWindowLook: (look) => {
        current = look;
        looks.push(look);
      },
    },
  });

  host.receive({ token: tokens.switching, kind: 'look-request' });
  host.receive({ token: tokens.switching, kind: 'look', payload: { opacity: 0.6, blur: 10 } });
  host.receive({ token, kind: 'look', payload: { opacity: -0.1, blur: 10 } });
  host.receive({ token, kind: 'look', payload: { opacity: 0.8, blur: 20, extra: true } });
  host.receive({ token: 'forged', kind: 'look-request' });

  expect(looks).toEqual([{ opacity: 0.8, blur: 20 }]);
  expect(scripts).toHaveLength(2);
  expect(scripts[0]).toContain('"look":{"opacity":1,"blur":0}');
  expect(scripts[1]).toContain('if (window === window.top) window.__durableDesktopReceive');
  expect(scripts[1]).toContain('"look":{"opacity":0.8,"blur":20}');
});

test("a window that can't be see-through, like Linux's, offers no window look", () => {
  const window: {
    top?: unknown;
    visorDesktop?: DesktopBrowserBridge;
    __electrobunSendToHost: (message: unknown) => void;
  } = { __electrobunSendToHost: () => {} };

  window.top = window;
  runInNewContext(
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: true, windowLook: false, frame: false }),
    ),
    { window, location: { origin }, self: { origin } },
  );

  expect(window.visorDesktop?.capabilities.windowLook).toBe(false);
  expect(window.visorDesktop?.capabilities.frame).toBe(false);
  expect(window.visorDesktop?.setWindowLook).toBeUndefined();
  expect(window.visorDesktop?.restartBackend).toBeDefined();
});

test("an opaque, sandboxed document at this Mac's address, like an artifact, gets no bridge", () => {
  const messages: unknown[] = [];

  const window: Record<string, unknown> = {
    __electrobunSendToHost: (message: unknown) => messages.push(message),
  };

  window.top = window;
  runInNewContext(
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: true, windowLook: true, frame: true }),
      [{ name: 'Tower', url: 'https://tower.example.com:3443' }],
    ),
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
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: false, windowLook: true, frame: true }),
    ),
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
  runInNewContext(
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: true, windowLook: true, frame: true }),
    ),
    {
      window,
      URL,
      location: { origin, href: `${origin}/chats` },
      self: { origin },
    },
  );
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

test('an app with notifications and a title bar of its own says whether it may show them', () => {
  const { bridge, messages } = bridgeFor(hostCapabilities({ frame: false }));

  void bridge?.notificationPermission?.();
  expect(messages).toEqual([{ token, kind: 'permission-status', payload: undefined }]);
  expect(bridge?.macPermission).toBeUndefined();
  expect(bridgeFor(hostCapabilities({ notifications: false })).bridge?.notificationPermission).toBe(
    undefined,
  );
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

test("this Mac's place in the link reaches only the instance page that asked for it", async () => {
  const tower = 'https://tower.example.com:3443';
  const asked: string[] = [];
  const answers: (string | undefined)[] = ['https://mac.example.com:3443', undefined];
  const window: Record<string, unknown> & { visorDesktop?: DesktopBrowserBridge } = {};
  const location = { origin: tower };
  const fallbacks: (() => void)[] = [];
  const scripts: string[] = [];

  const page = createContext({
    window,
    location,
    self: location,
    setTimeout: (fallback: () => void) => fallbacks.push(fallback),
    clearTimeout: () => {},
  });

  const host = interactions({
    execute: (script) => {
      scripts.push(script);
      runInContext(script, page);
    },
    instances: () => [{ name: 'Tower', url: tower }],
    adapter: {
      paneHost: async () => {
        asked.push('asked');

        return answers.shift();
      },
    },
  });

  window.top = window;
  window.__electrobunSendToHost = (message: unknown) => host.receive(message);
  runInContext(
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: false, windowLook: false, frame: true }),
      [{ name: 'Tower', url: tower }],
    ),
    page,
  );

  const bridge = window.visorDesktop;

  expect(await bridge?.paneHost?.()).toBe('https://mac.example.com:3443');
  expect(await bridge?.paneHost?.()).toBeUndefined();

  host.receive({ token: tokens.switching, kind: 'pane-host', payload: { id: 9, origin } });
  host.receive({
    token: tokens.switching,
    kind: 'pane-host',
    payload: { id: 9, origin: 'https://evil.invalid' },
  });
  host.receive({ token: 'forged', kind: 'pane-host', payload: { id: 9, origin: tower } });
  expect(asked).toHaveLength(2);

  answers.push('https://mac.example.com:3443');

  const sent = scripts.length;
  const pending = bridge?.paneHost?.();

  location.origin = 'https://evil.invalid';
  await eventually(() => scripts.length > sent);
  location.origin = tower;
  fallbacks.at(-1)?.();
  expect(asked).toHaveLength(3);
  expect(await pending).toBeUndefined();
});

test("this Mac's own page has no pane host to ask for", () => {
  const window: {
    top?: unknown;
    visorDesktop?: DesktopBrowserBridge;
    __electrobunSendToHost: () => void;
  } = {
    __electrobunSendToHost: () => {},
  };

  window.top = window;
  runInNewContext(
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: true, windowLook: true, frame: true }),
    ),
    { window, location: { origin }, self: { origin } },
  );
  expect(window.visorDesktop?.paneHost).toBeUndefined();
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
    adapter: { requestPermission: async () => 'granted' },
  });

  host.receive({ token, kind: 'permission' });
  await eventually(() => scripts.length === 1);
  location.origin = 'https://visor-tower.example.com';
  host.receive({ token, kind: 'permission' });
  await eventually(() => scripts.length === 2);

  expect(heard).toEqual([{ origin, message: { kind: 'permission', permission: 'granted' } }]);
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
    desktopInteractionPreload(
      origin,
      tokens,
      hostCapabilities({ notifications: false, windowLook: false, frame: true }),
      [{ name: 'This Mac', url: origin }],
    ),
    page,
  );

  const bridge = window.visorDesktop;
  const names = () => bridge?.instances.map((instance) => instance.name);

  expect(names()).toEqual(['This Mac', 'Tower']);
  bridge?.onInstances?.((instances) => heard.push(instances.map((instance) => instance.name)));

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

test('Go menu and remote notification switches sign in through the backend, cancel stale switches, and stay put when offline', async () => {
  const tower = { name: 'Tower', url: 'https://tower.example.com:3443' };
  const opened: string[] = [];
  const scripts: string[] = [];
  const requested: unknown[][] = [];
  let deferred: Promise<{ ok: true; url: string } | { ok: false }> | undefined;

  let answer: { ok: true; url: string } | { ok: false } = {
    ok: true,
    url: `${tower.url}/api/auth/linked?claim=${'b'.repeat(43)}&next=%2Fwork%2FPROJ-9`,
  };

  const host = interactions({
    instances: () => [{ name: 'This Mac', url: origin }, tower],
    execute: (script) => scripts.push(script),
    adapter: {
      open: (url) => opened.push(url),
      notify: () => {},
      signInInstance: async (url, next) => {
        requested.push([url, next]);

        return deferred ?? answer;
      },
    },
  });

  host.navigated(`${tower.url}/work/PROJ-9`);
  host.navigated(`${origin}/chat/home-1`);
  host.switchTo(tower.url);
  await eventually(() => opened.length === 1);
  expect(requested).toEqual([[tower.url, '/work/PROJ-9']]);
  expect(opened).toEqual([
    `${tower.url}/api/auth/linked?claim=${'b'.repeat(43)}&next=%2Fwork%2FPROJ-9`,
  ]);
  expect(scripts.some((script) => script.includes('"kind":"switching"'))).toBe(true);

  answer = {
    ok: true,
    url: `${tower.url}/api/auth/linked?claim=${'c'.repeat(43)}&next=%2Fcalendar`,
  };
  host.receive({
    token,
    kind: 'notify',
    payload: {
      ...notification,
      id: 'remote-cal',
      target: { path: '/calendar?date=2026-12-14', instance: tower.url },
    },
  });
  host.clickNotification('remote-cal');
  await eventually(() => opened.length === 2);
  expect(requested.at(-1)).toEqual([tower.url, '/calendar']);
  expect(opened.at(-1)).toBe(
    `${tower.url}/api/auth/linked?claim=${'c'.repeat(43)}&next=%2Fcalendar`,
  );

  let release!: (value: { ok: true; url: string } | { ok: false }) => void;

  deferred = new Promise((resolve) => {
    release = resolve;
  });
  host.switchTo(tower.url);
  host.switchTo(origin);
  expect(opened.at(-1)).toBe(`${origin}/chat/home-1`);
  release({ ok: true, url: `${tower.url}/api/auth/linked?claim=${'d'.repeat(43)}` });
  await deferred;
  await Promise.resolve();
  expect(opened).toHaveLength(3);

  deferred = undefined;
  answer = { ok: false };

  const beforeFail = scripts.length;

  host.switchTo(tower.url);
  await eventually(() =>
    scripts.slice(beforeFail).some((script) => script.includes('"kind":"failed"')),
  );
  expect(opened).toHaveLength(3);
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
