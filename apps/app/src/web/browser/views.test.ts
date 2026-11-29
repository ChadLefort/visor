/** @vitest-environment happy-dom */
import { expect, it, vi } from 'bun:test';

import { waitFor } from '@testing-library/react';
import type { BrowserFrameInput } from '@visor/shared/conversation';
import { restoreAfterTest } from '@visor/testing/render.fixture';

import { generalTicket } from '~/web/local-tasks/test-fixtures';

import { keepBrowserProfile, projectProfile } from './profiles';
import {
  desktopBrowserSupport,
  desktopBrowserView,
  forgetDesktopTab,
  openDesktopTab,
  signOutDesktopBrowser,
  syncDesktopBrowsers,
  type ViewHandlers,
} from './views';
import { defineFakeWebview } from './webview.fixture';

// Each view's page, by the scripts the pane ran in it.
const scripts = new Map<HTMLElement, string[]>();

// The next view made gets no browser, as the first in a saved profile can't.
let deadNext = false;

// Views outlive a page by design, so this file defines the tag once and gives each test a ticket.
const { FakeWebview } = defineFakeWebview({
  load: () => {},
  run: (view, js) => scripts.set(view, [...(scripts.get(view) ?? []), js]),
  starts: () => {
    const starts = !deadNext;

    deadNext = false;

    return starts;
  },
});

let tickets = 0;

const homeBridge = (cleared: string[]) => ({
  clearBrowser: (name: string) => cleared.push(name),
});

// What the backend's board says is gone, asked just now, after every view these tests made.
const gone = (...keys: string[]) => ({
  asked: Date.now() + 1,
  of: Math.max(keys.length, 1),
  keys: new Set(keys),
});

const open = () => {
  const key = `${generalTicket.key}-${++tickets}`;
  const ticket = { ...generalTicket, key, browser: { id: 'tab', url: 'https://example.test/' } };
  const closed: string[] = [];
  const frames: BrowserFrameInput[] = [];
  const popups: string[] = [];
  const answers: (() => void)[] = [];

  const handlers: ViewHandlers = {
    newWindow: (_key, _url, opener) => {
      if (opener) popups.push(openDesktopTab(key, 'tab', handlers, true, opener));
    },
    close: (_key, tab) => closed.push(tab),
    frameMessage: (_key, message, signal) => {
      frames.push(message);

      // A request the pane cancels fails, as fetch does.
      return new Promise((resolve, reject) => {
        answers.push(() => resolve({ status: 'done' }));
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    },
  };

  syncDesktopBrowsers([ticket], [], handlers, [], gone(), false);

  const sync = () => syncDesktopBrowsers([ticket], [], handlers, [], gone(), false);

  return { key, closed, frames, popups, answers, handlers, sync };
};

const viewOf = (key: string, tab: string) => {
  const view = desktopBrowserView(key, tab);

  if (!(view instanceof FakeWebview)) throw new Error(`No view for ${tab}.`);

  return view;
};

const made = () => document.querySelectorAll('electrobun-webview').length;

it("keeps a ticket's profile when its browser closes, and clears it once the ticket is removed", () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge(cleared) });

  const key = `${generalTicket.key}-${++tickets}`;
  const { handlers } = open();
  // A chat in a folder, like a ticket, has a profile of its own.
  const closed = { ...generalTicket, kind: 'chat' as const, key, workspace: '/work/project' };
  const shown = { ...closed, browser: { id: 'tab', url: 'https://example.test/' } };
  const profile = `persist:visor-${key.toLowerCase()}`;

  syncDesktopBrowsers([shown], [], handlers, [], gone(), false);
  expect(viewOf(key, 'tab').getAttribute('partition')).toBe(profile);

  // Closed with the toolbar's X: the ticket stays, without a browser.
  syncDesktopBrowsers([closed], [], handlers, [], gone(), false);
  expect(cleared).not.toContain(profile);

  syncDesktopBrowsers([shown], [], handlers, [], gone(), false);
  expect(viewOf(key, 'tab').getAttribute('partition')).toBe(profile);
  syncDesktopBrowsers([], [], handlers, [], gone(key), false);
  expect(cleared.filter((name) => name === profile)).toHaveLength(1);

  syncDesktopBrowsers([], [], handlers, [], gone(key), false);
  expect(cleared.filter((name) => name === profile)).toHaveLength(1);
});

it("clears a chat's own profile only once the board says it's gone, never on the dashboard alone", () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge(cleared) });

  const key = `${generalTicket.key}-${++tickets}`;
  const { handlers } = open();
  const chat = { ...generalTicket, kind: 'chat' as const, key, workspace: '/work/project' };
  const shown = { ...chat, browser: { id: 'tab', url: 'https://example.test/' } };
  const profile = `persist:visor-${key.toLowerCase()}`;

  // An answer asked before the view was made says nothing about it.
  const asked = Date.now() - 1;

  syncDesktopBrowsers([shown], [], handlers, [], gone(), false);
  // Off the dashboard, archived or brought back elsewhere, while the board still has it.
  syncDesktopBrowsers([], [], handlers, [], gone(), false);
  // Before the board has answered, as on the first launch after an upgrade.
  syncDesktopBrowsers([], [], handlers, [], undefined, false);
  // An old answer, from before its view was made.
  syncDesktopBrowsers([], [], handlers, [], { asked, of: 1, keys: new Set([key]) }, false);
  // Gone by the board, but its browser is open here again.
  syncDesktopBrowsers([shown], [], handlers, [], gone(key), false);
  expect(cleared).not.toContain(profile);

  syncDesktopBrowsers([], [], handlers, [], gone(key), false);
  expect(cleared).toContain(profile);
});

it("keeps every sign-in when one answer says too many of this device's conversations are gone", () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge(cleared) });

  const { handlers } = open();
  const keys = Array.from({ length: 10 }, (_, index) => `chat-folder-${++tickets}-${index}`);

  for (const key of keys) keepBrowserProfile(key, `persist:visor-${key}`);

  // A backend serving another profile, or an older database, knows none of them.
  syncDesktopBrowsers([], [], handlers, [], { ...gone(...keys), of: 10 }, false);
  expect(cleared).toEqual([]);

  const [removed = ''] = keys;

  syncDesktopBrowsers([], [], handlers, [], { ...gone(removed), of: 10 }, false);
  expect(cleared).toEqual([`persist:visor-${removed}`]);
});

it("keeps every project's sign-ins when the projects list comes back empty, and clears one removed", () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge(cleared) });

  const { handlers } = open();
  const folders = ['a', 'b', 'c'].map((name) => `/work/${name}-${++tickets}`);

  for (const folder of folders) keepBrowserProfile('PROJ-1', projectProfile(folder));

  syncDesktopBrowsers([], [], handlers, [], undefined, false);
  expect(cleared).toEqual([]);

  const [kept = '', other = '', removed = ''] = folders;

  syncDesktopBrowsers([], [], handlers, [kept, other], undefined, false);
  expect(cleared).toEqual([projectProfile(removed)]);
});

it('gives general chats one profile between them, which outlasts every chat', () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge(cleared) });

  const { handlers } = open();

  const chats = ['one', 'other'].map((name) => ({
    ...generalTicket,
    kind: 'chat' as const,
    key: `${generalTicket.key}-${name}-${++tickets}`,
    browser: { id: 'tab', url: 'https://example.test/' },
  }));

  syncDesktopBrowsers(chats, [], handlers, [], gone(), false);

  const profiles = chats.map(({ key }) => viewOf(key, 'tab').getAttribute('partition'));

  expect(profiles).toEqual(['persist:visor-_general', 'persist:visor-_general']);

  syncDesktopBrowsers([], [], handlers, [], gone(), false);
  expect(cleared).not.toContain('persist:visor-_general');
});

it("shares one profile across a project's tickets and chats, cleared once the project goes", () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge(cleared) });

  const { handlers } = open();
  const project = `/work/site-${++tickets}`;
  const profile = projectProfile(project);
  const browser = { id: 'tab', url: 'https://example.test/' };
  const ticket = { ...generalTicket, key: `PROJ-${++tickets}`, repository: project, browser };

  const chat = {
    ...generalTicket,
    kind: 'chat' as const,
    key: `chat-${++tickets}`,
    repository: project,
    browser,
  };

  expect(profile).toMatch(/^persist:visor-[a-z0-9._-]{1,200}$/);
  syncDesktopBrowsers([ticket, chat], [], handlers, [project], gone(), false);
  expect([ticket, chat].map(({ key }) => viewOf(key, 'tab').getAttribute('partition'))).toEqual([
    profile,
    profile,
  ]);

  syncDesktopBrowsers([chat], [], handlers, [project], gone(), false);
  syncDesktopBrowsers([], [], handlers, [project], gone(), false);
  expect(cleared).not.toContain(profile);

  syncDesktopBrowsers([], [], handlers, [], gone(), false);
  syncDesktopBrowsers([], [], handlers, [], gone(), false);
  expect(cleared.filter((name) => name === profile)).toHaveLength(1);
});

it("signs out of a browser by clearing its profile and reloading the project's pages in it", () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge(cleared) });

  const { handlers } = open();
  const project = `/work/app-${++tickets}`;
  const browser = { id: 'tab', url: 'https://example.test/' };

  const [first, second] = [1, 2].map(() => ({
    ...generalTicket,
    key: `PROJ-${++tickets}`,
    repository: project,
    browser,
  }));

  if (!first || !second) throw new Error('Missing the tickets.');

  syncDesktopBrowsers([first, second], [], handlers, [project], gone(), false);

  const reloads = [first, second].map(({ key }) => {
    const view = viewOf(key, 'tab');

    return vi.spyOn(view, 'reload');
  });

  // Only what signing out clears, not the profile of the ticket this sync left behind.
  cleared.length = 0;
  signOutDesktopBrowser(first.key);

  expect(cleared).toEqual([projectProfile(project)]);
  expect(reloads.map((reload) => reload.mock.calls.length)).toEqual([1, 1]);
});

it("hands a closed tab's view to the next tab rather than making another", () => {
  const before = made();
  const { key, handlers, sync } = open();
  const first = openDesktopTab(key, 'tab', handlers, false);

  expect(made() - before).toBe(2);

  forgetDesktopTab(key, first);
  sync();
  openDesktopTab(key, 'tab', handlers, false);

  expect(made() - before).toBe(2);
});

it('closes a tab a page opened when its page calls window.close(), and ignores it elsewhere', () => {
  const { key, closed, handlers } = open();
  const opened = openDesktopTab(key, 'tab', handlers, true);
  const own = openDesktopTab(key, 'tab', handlers, false);

  const ask = (tab: string, detail: unknown) => viewOf(key, tab).receive(detail);

  // The view's preload turns the page's window.close() into a message for the pane.
  const sent: unknown[] = [];
  const close = window.close;

  restoreAfterTest(() => {
    window.close = close;
    Reflect.deleteProperty(window, '__electrobunSendToHost');
  });
  Object.assign(window, { __electrobunSendToHost: (message: unknown) => sent.push(message) });
  new Function(desktopBrowserView(key, opened)?.getAttribute('preload') ?? '')();
  window.close();

  expect(sent).toHaveLength(1);

  const [request] = sent;

  ask(own, request);
  ask(opened, { type: 'something-else' });
  expect(closed).toEqual([]);

  ask(opened, request);
  expect(closed).toEqual([opened]);
});

const AUTH = 'https://auth.test';
const FRAME = `${AUTH}/__/auth/iframe?apiKey=key&appName=app`;
const DOC = 'd'.repeat(32);

const openPopup = () => {
  const opened = open();
  const { key, popups } = opened;

  const opening = {
    type: 'visor:window-open',
    id: 'a'.repeat(32),
    url: `${AUTH}/__/auth/handler`,
    // gapi gives Firebase's frame a fragment that changes every load.
    frames: [`${FRAME}#id=I0_1&rpctoken=1`, 'https://elsewhere.test/frame', null],
  };

  viewOf(key, 'tab').receive(opening);

  const popup = viewOf(key, popups[0] ?? '');

  // What the pane asks the popup's page to confirm, answered as the preload does.
  const confirm = () => {
    const token = /confirm\("[0-9a-f]{32}", "([0-9a-f]{32})"/.exec(
      scripts.get(popup)?.at(-1) ?? '',
    )?.[1];

    popup.receive({ type: 'visor:confirm', token });
  };

  const post = (fields: Record<string, unknown>) =>
    popup.receive({
      type: 'visor:frame-message',
      doc: DOC,
      origin: AUTH,
      targetOrigin: AUTH,
      frame: 0,
      reply: 'b'.repeat(32),
      data: { eventType: 'sendAuthEvent' },
      ...fields,
    });

  return { ...opened, popup, opening, confirm, post };
};

it("builds the opener's frames at the popup's origin into its view, and reuses it only for those", () => {
  const { key, popup, popups, opening, sync, handlers } = openPopup();

  expect(popup.getAttribute('preload')).toContain(
    `[{"href":"${FRAME}","origin":"${AUTH}"},null,null]`,
  );

  // Freed, the popup's view waits for a popup with the same frames; a plain tab gets another.
  forgetDesktopTab(key, popups[0] ?? '');
  sync();
  expect(viewOf(key, openDesktopTab(key, 'tab', handlers, false))).not.toBe(popup);

  viewOf(key, 'tab').receive({
    ...opening,
    frames: [`${FRAME}#id=I0_2&rpctoken=2`, 'https://elsewhere.test/frame', null],
  });
  expect(viewOf(key, popups[1] ?? '')).toBe(popup);
});

it('keeps a page opening popups with new frames each time to a few views', () => {
  const { key, popup, popups, sync } = openPopup();
  const opener = viewOf(key, 'tab');
  const views = new Set([popup]);

  for (let index = 1; index < 10; index += 1) {
    forgetDesktopTab(key, popups.at(-1) ?? '');
    sync();
    opener.receive({
      type: 'visor:window-open',
      id: 'a'.repeat(32),
      url: `${AUTH}/__/auth/handler`,
      frames: [`${FRAME}&load=${index}`],
    });
    views.add(viewOf(key, popups.at(-1) ?? ''));
  }

  // Four with frames, then one with none, where messages to frames go nowhere.
  expect(views.size).toBe(5);
  expect(viewOf(key, popups.at(-1) ?? '').getAttribute('preload')).toContain(
    'Object.freeze([].map',
  );
});

it("delivers a popup page's message to its opener's frame once the page confirms it", async () => {
  const { popup, confirm, post, frames, answers } = openPopup();

  post({});
  expect(frames).toEqual([]);

  confirm();
  expect(frames).toEqual([
    {
      popup: expect.any(String),
      opener: 'tab',
      frame: FRAME,
      origin: AUTH,
      data: { eventType: 'sendAuthEvent' },
    },
  ]);

  answers.shift()?.();
  await waitFor(() =>
    expect(scripts.get(popup)?.at(-1)).toContain(
      `frameReply("${'b'.repeat(32)}", {"status":"done"}, "${AUTH}")`,
    ),
  );
});

it('sends one frame message from a popup at a time, dropping the rest', async () => {
  const { popup, confirm, post, frames, answers } = openPopup();

  for (let index = 0; index < 3; index += 1) {
    post({ reply: String(index).repeat(32) });
    confirm();
  }

  expect(frames).toHaveLength(1);
  expect(scripts.get(popup)?.filter((script) => script.includes(', undefined, '))).toHaveLength(2);

  answers.shift()?.();
  await waitFor(() =>
    expect(scripts.get(popup)?.some((script) => script.includes('{"status":"done"}'))).toBe(true),
  );
  post({});
  confirm();
  expect(frames).toHaveLength(2);
});

it("refuses a frame message to another origin's frame, from a page that isn't a popup, or too large", () => {
  const { key, popup, post, frames } = openPopup();
  const opener = viewOf(key, 'tab');

  // A frame of another origin, even claiming that origin, or a target that isn't the frame's.
  post({ frame: 1 });
  post({ origin: 'https://elsewhere.test', targetOrigin: '*', frame: 1 });
  post({ targetOrigin: 'https://elsewhere.test' });
  post({ data: 'x'.repeat(60_001) });

  // The opener's own page, which no page opened.
  opener.receive({
    type: 'visor:frame-message',
    doc: DOC,
    origin: AUTH,
    targetOrigin: AUTH,
    frame: 0,
    reply: 'b'.repeat(32),
    data: {},
  });

  const ran = (view: HTMLElement, text: string) =>
    scripts.get(view)?.filter((script) => script.includes(text)).length ?? 0;

  // Each refusal lets the sender's port go, and none asks the page to confirm.
  expect(ran(popup, 'frameReply')).toBe(3);
  expect(ran(opener, 'frameReply')).toBe(1);
  expect(ran(popup, '.confirm(')).toBe(0);
  expect(frames).toEqual([]);
});

it('swaps a view that never gets a browser for a new one in its place', () => {
  vi.useFakeTimers();
  restoreAfterTest(() => vi.useRealTimers());
  deadNext = true;

  const before = made();
  const { key } = open();
  const dead = viewOf(key, 'tab');

  dead.style.left = '40px';
  vi.advanceTimersByTime(1000);

  const fresh = viewOf(key, 'tab');

  expect(fresh).not.toBe(dead);
  expect(fresh.style.left).toBe('40px');
  expect(made()).toBe(before + 2);

  // The new view loaded, so nothing more is made.
  vi.advanceTimersByTime(5000);
  expect(made()).toBe(before + 2);
});

it('hides a loaded view while it goes to another page, until that page loads or a moment passes', () => {
  vi.useFakeTimers();
  restoreAfterTest(() => vi.useRealTimers());

  const { key } = open();
  const view = viewOf(key, 'tab');
  const shown: boolean[] = [];

  view.toggleTransparent = (value?: boolean) => {
    shown.push(!value);
  };

  view.listeners.get('will-navigate')?.(new CustomEvent('will-navigate'));
  view.listeners.get('dom-ready')?.(
    new CustomEvent('dom-ready', { detail: 'https://example.test/' }),
  );
  expect(shown).toEqual([false, true]);

  view.listeners.get('will-navigate')?.(new CustomEvent('will-navigate'));
  vi.advanceTimersByTime(800);
  expect(shown).toEqual([false, true, false, true]);
});

it("lets Firebase's retry through when an answer is late, counting from the preload's acknowledgement", async () => {
  vi.useFakeTimers();
  restoreAfterTest(() => vi.useRealTimers());

  const { popup, confirm, post, frames } = openPopup();

  // The preload acknowledged as the message left; the page takes a second to confirm it.
  post({});
  vi.advanceTimersByTime(1000);
  confirm();
  expect(frames).toHaveLength(1);

  // The rest of Firebase's 3 s: the handler has given up on that answer and sends again.
  vi.advanceTimersByTime(2000);
  vi.useRealTimers();
  await waitFor(() =>
    expect(scripts.get(popup)?.at(-1)).toContain(`frameReply("${'b'.repeat(32)}", undefined, `),
  );

  post({ reply: '2'.repeat(32) });
  confirm();
  expect(frames).toHaveLength(2);
});

it("offers the pane on this computer's own page without a host's address", () => {
  expect(desktopBrowserSupport(false, undefined)).toBe(true);
});

const LINKED = 'persist:visor-linked-0123456789abcdef-fedcba9876543210';

it("draws another instance's pane in the partition its board names, and nothing without one, clearing none of this computer's profiles", () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: { clearBrowser: (name: string) => cleared.push(name) } });

  const { handlers } = open();
  const browser = { id: 'tab', url: 'https://example.test/' };

  const linked = {
    ...generalTicket,
    key: `PROJ-${++tickets}`,
    browser: { ...browser, partition: LINKED },
  };

  const plain = { ...generalTicket, key: `PROJ-${++tickets}`, browser };

  const own = {
    ...plain,
    key: `PROJ-${++tickets}`,
    browser: { ...browser, partition: 'persist:visor-_general' },
  };

  syncDesktopBrowsers([linked, plain, own], [], handlers, [], gone(), true);

  expect(viewOf(linked.key, 'tab').getAttribute('partition')).toBe(LINKED);
  expect(desktopBrowserView(plain.key, 'tab')).toBeUndefined();
  expect(desktopBrowserView(own.key, 'tab')).toBeUndefined();

  keepBrowserProfile(plain.key, `persist:visor-${plain.key.toLowerCase()}`);
  syncDesktopBrowsers([], [], handlers, [], gone(plain.key, linked.key), true);
  expect(cleared).toEqual([]);
});

it("never clears a linked pane's profile as a gone conversation's own", () => {
  const cleared: string[] = [];

  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge(cleared) });

  const { handlers } = open();
  const key = `PROJ-${++tickets}`;

  keepBrowserProfile(key, LINKED);
  syncDesktopBrowsers([], [], handlers, [], gone(key), false);
  expect(cleared).not.toContain(LINKED);
});

it('makes no view at home for a chat whose pane is on another computer, whatever partition the board names', () => {
  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge([]) });

  const { handlers } = open();
  const browser = { id: 'tab', url: 'https://example.test/' };

  const elsewhere = {
    ...generalTicket,
    key: `PROJ-${++tickets}`,
    browser: { ...browser, partition: LINKED, host: { name: 'Mac' } },
  };

  const own = { ...generalTicket, key: `PROJ-${++tickets}`, browser };

  syncDesktopBrowsers([elsewhere, own], [], handlers, [], gone(), false);

  expect(desktopBrowserView(elsewhere.key, 'tab')).toBeUndefined();
  expect(viewOf(own.key, 'tab').getAttribute('partition')).toBe(
    `persist:visor-${own.key.toLowerCase()}`,
  );
});

it('gives no view at home to a key whose own profile would pass for a linked one', () => {
  restoreAfterTest(() => Reflect.deleteProperty(window, 'visorDesktop'));
  Object.assign(window, { visorDesktop: homeBridge([]) });

  const { handlers } = open();
  const key = 'linked-0123456789abcdef-fedcba9876543210';
  const ticket = { ...generalTicket, key, browser: { id: 'tab', url: '' } };

  syncDesktopBrowsers([ticket], [], handlers, [], gone(), false);

  expect(desktopBrowserView(key, 'tab')).toBeUndefined();
});

// happy-dom lays nothing out, so an element's box is wherever its inline style puts it.
const boxesFromStyles = () => {
  const px = (value: string) => Number.parseFloat(value) || 0;

  const measure = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: Element,
  ) {
    const { left, top, width, height } = this instanceof HTMLElement ? this.style : {};

    return new DOMRect(px(left ?? ''), px(top ?? ''), px(width ?? ''), px(height ?? ''));
  });

  restoreAfterTest(() => measure.mockRestore());
};

type Box = { left: number; top: number; width: number; height: number };

const showOverlay = (
  [name, value]: [string, string],
  { left, top, width, height }: Box,
  css: string,
) => {
  const overlay = document.createElement('div');

  overlay.setAttribute(name, value);
  overlay.setAttribute(
    'style',
    `position: fixed; left: ${left}px; top: ${top}px; width: ${width}px; height: ${height}px; ${css}`,
  );
  document.body.append(overlay);
  restoreAfterTest(() => overlay.remove());
};

const covered = (holes: DOMRect[], x: number, y: number) =>
  holes.some((hole) => x >= hole.x && x < hole.right && y >= hole.y && y < hole.bottom);

const within =
  ({ left, top, width, height }: Box) =>
  (hole: DOMRect) =>
    hole.x >= left && hole.y >= top && hole.right <= left + width && hole.bottom <= top + height;

it("cuts a rounded overlay's shape out of the view, so the page shows through its corners", async () => {
  boxesFromStyles();

  const { key } = open();
  const view = viewOf(key, 'tab');
  const box = { left: 100, top: 50, width: 200, height: 120 };
  const radius = 12;

  showOverlay(['data-placement', 'bottom'], box, `border-radius: ${radius}px`);

  // Each corner's arc is centred `radius` in from both of its sides.
  const centres = [
    [box.left + radius, box.top + radius],
    [box.left + box.width - radius, box.top + radius],
    [box.left + box.width - radius, box.top + box.height - radius],
    [box.left + radius, box.top + box.height - radius],
  ];

  const nearest = (x: number, y: number) =>
    Math.min(...centres.map(([cx = 0, cy = 0]) => Math.hypot(x - cx, y - cy)));

  const inCorner = (x: number, y: number) =>
    (x < box.left + radius || x > box.left + box.width - radius) &&
    (y < box.top + radius || y > box.top + box.height - radius);

  await waitFor(() => expect(view.holes.some(within(box))).toBe(true));

  const wrong: string[] = [];

  for (let x = box.left + 0.25; x < box.left + box.width; x += 0.5)
    for (let y = box.top + 0.25; y < box.top + box.height; y += 0.5) {
      const distance = inCorner(x, y) ? nearest(x, y) : 0;
      const hole = covered(view.holes, x, y);

      if (distance <= radius - 1 && !hole) wrong.push(`${x},${y} uncut`);

      if (distance >= radius + 1 && hole) wrong.push(`${x},${y} cut`);
    }

  expect(wrong).toEqual([]);
});

it('cuts an overlay rounded only at the bottom square at its top', async () => {
  boxesFromStyles();

  const { key } = open();
  const view = viewOf(key, 'tab');
  const box = { left: 100, top: 50, width: 200, height: 120 };

  showOverlay(['data-placement', 'top'], box, 'border-radius: 0 0 12px 12px');

  await waitFor(() => expect(view.holes.some(within(box))).toBe(true));
  expect(covered(view.holes, box.left + 0.5, box.top + 0.5)).toBe(true);
  expect(covered(view.holes, box.left + box.width - 0.5, box.top + 0.5)).toBe(true);
  expect(covered(view.holes, box.left + 0.5, box.top + box.height - 0.5)).toBe(false);
  expect(covered(view.holes, box.left + box.width - 0.5, box.top + box.height - 0.5)).toBe(false);
});

it('cuts a square overlay and a modal backdrop out whole, as one rectangle each', async () => {
  boxesFromStyles();

  const { key } = open();
  const view = viewOf(key, 'tab');
  const menu = { left: 100, top: 50, width: 200, height: 120 };
  const backdrop = { left: 0, top: 0, width: 1280, height: 800 };

  showOverlay(['role', 'menu'], menu, '');
  showOverlay(['data-rac', ''], backdrop, '--visual-viewport-height: 800px; border-radius: 12px');

  const rects = () =>
    view.holes.map(({ x, y, width, height }) => ({ left: x, top: y, width, height }));

  await waitFor(() => expect(rects()).toEqual([menu, backdrop]));
});

it('keeps the corners of a rounded popover cut when a square menu fills it', async () => {
  boxesFromStyles();

  const { key } = open();
  const view = viewOf(key, 'tab');
  const box = { left: 100, top: 50, width: 200, height: 120 };

  showOverlay(['data-placement', 'bottom'], box, 'border-radius: 12px');

  const menu = document.createElement('div');

  menu.setAttribute('role', 'menu');
  menu.setAttribute(
    'style',
    'position: fixed; left: 100px; top: 50px; width: 200px; height: 120px',
  );
  document.body.lastElementChild?.append(menu);

  await waitFor(() => expect(view.holes.length).toBeGreaterThan(1));
  expect(covered(view.holes, box.left + 0.5, box.top + 0.5)).toBe(false);
  expect(covered(view.holes, box.left + box.width - 0.5, box.top + box.height - 0.5)).toBe(false);
  expect(covered(view.holes, box.left + box.width / 2, box.top + box.height / 2)).toBe(true);
});

it("moves an overlay's hole with it when a resize or scroll moves it without resizing it", async () => {
  boxesFromStyles();

  const { key } = open();
  const view = viewOf(key, 'tab');
  const box = { left: 100, top: 50, width: 200, height: 120 };

  showOverlay(['role', 'menu'], box, '');

  const overlay = document.body.lastElementChild;

  if (!(overlay instanceof HTMLElement)) throw new Error('No overlay.');

  const rects = () =>
    view.holes.map(({ x, y, width, height }) => ({ left: x, top: y, width, height }));

  await waitFor(() => expect(rects()).toEqual([box]));

  overlay.style.left = '400px';
  window.dispatchEvent(new Event('resize'));
  await waitFor(() => expect(rects()).toEqual([{ ...box, left: 400 }]));

  overlay.style.top = '300px';
  overlay.dispatchEvent(new Event('scroll'));
  await waitFor(() => expect(rects()).toEqual([{ ...box, left: 400, top: 300 }]));
});
