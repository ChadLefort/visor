import { LINKED_PARTITION } from '@visor/shared/browser-partition';
import type { BrowserFrameInput } from '@visor/shared/conversation';
import type { Ticket } from '@visor/shared/types';

import { desktopBridge } from '@/web/shared/desktop-bridge';

import {
  confirmScript,
  type FrameMessage,
  frameReplyScript,
  fromOpenerScript,
  fromPopupScript,
  OPENER_CLOSED_SCRIPT,
  type OpenerFrame,
  openerFrames,
  type PageMessage,
  pageMessage,
  popupClosedScript,
  type RelayedMessage,
  viewPreload,
} from './popups';
import {
  browserProfile,
  dropBrowserProfiles,
  type GoneConversations,
  keepBrowserProfile,
} from './profiles';
import { startPage, type StartServer, startTheme } from './start-page';

type WebviewElement = HTMLElement & {
  /** Electrobun's own: the native view's id once it has started. */
  webviewId?: number | null;
  loadURL: (url: string) => void;
  loadHTML: (html: string) => void;
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
  togglePassthrough: (value?: boolean) => void;
  toggleTransparent: (value?: boolean) => void;
  toggleDevTools: () => void;
  syncDimensions: (force?: boolean) => void;
  executeJavascript: (js: string) => void;
  on: (
    event: 'new-window-open' | 'host-message' | 'dom-ready' | 'will-navigate',
    listener: (event: CustomEvent) => void,
  ) => void;
};

/**
 * The tab whose page opened a popup, the id of the window handle that page holds for it, and the
 * frames it had then.
 */
type PopupOpener = { tab: string; handle: string; frames: OpenerFrame[] };

/**
 * A native view, showing one of a ticket's tabs or free for the next one. Electrobun fixes a view's
 * preload and profile when it makes the view, so a popup view, whose pages get a `window.opener`
 * with its opener's frames, only ever shows popups from openers with those frames, and a view never
 * shows a tab from another profile, as when a general chat is given a folder.
 */
type Slot = {
  element: WebviewElement;
  preload: string;
  profile: string;
  tab?: string;
  start?: string;
  opened?: boolean;
  link?: PopupOpener;
};

/**
 * A ticket's views. Removing an embedded CEF view can close the whole window, so views are created
 * outside React, never removed, and parked offscreen with a blank page when no tab needs them. The
 * backend starts a reused view's history again once it finds the next tab's page.
 */
type TicketViews = {
  slots: Slot[];
  active?: string;
  pending: Set<string>;
  browserId?: string;
  profile?: string;
};

const views = new Map<string, TicketViews>();

/** The servers the last sync saw, for a new tab's start page. */
let latestServers: StartServer[] = [];

const PARKED = { left: '-20000px', top: '0px', width: '1280px', height: '800px' };

const park = (element: WebviewElement) => Object.assign(element.style, PARKED);

/**
 * What gets cut out of the native view so it shows on top. A modal's whole backdrop is cut out too,
 * found by the viewport size React Aria's ModalOverlay sets on it, since the native view can't be
 * dimmed and would otherwise stay bright over the blur.
 */
const MASKS =
  '[data-placement],[role="tooltip"],[role="dialog"],[role="alertdialog"],[role="menu"],[data-rac][style*="--visual-viewport-height"]';

const allSlots = () => [...views.values()].flatMap((ticket) => ticket.slots);

const syncAll = () => {
  for (const { element } of allSlots()) element.syncDimensions(true);
};

const masked = (node: Node) =>
  node instanceof HTMLElement ? [node, ...node.querySelectorAll<HTMLElement>(MASKS)] : [];

// Electrobun only resends mask regions when the view moves, so overlays that open over a still
// view (tooltips, menus, dialogs) force a sync to be cut out of it. They can grow after opening,
// like a dialog whose screenshot loads, so their size is watched too. A sheet that slides in is
// measured part way off screen, and moving doesn't resize it, so the end of any animation or
// transition syncs again.
let overlays: MutationObserver | undefined;
let resizes: ResizeObserver | undefined;

// The animated element can be an overlay, sit inside one, or hold one, like a sheet's dialog.
const settled = ({ target }: Event) => {
  if (target instanceof Element && (target.closest(MASKS) ?? target.querySelector(MASKS)))
    syncAll();
};

const watchOverlays = () => {
  resizes ??= new ResizeObserver(syncAll);

  overlays ??= new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes)
        for (const element of masked(node)) resizes?.observe(element);

      for (const node of record.removedNodes)
        for (const element of masked(node)) resizes?.unobserve(element);
    }

    syncAll();
  });
  overlays.observe(document.body, { childList: true });
  document.addEventListener('animationend', settled, true);
  document.addEventListener('transitionend', settled, true);
};

// A view belongs to the window, not to this page, so one showing as the page reloads, or the window
// switches instance, stays drawn over the next page where it was, out of that page's reach.
// Electrobun sends a frame only from its own timer, which a leaving page never runs again, so every
// view sends its parked frame itself. One parked just before may not have sent it yet, so a view
// already parked here sends it too.
const parkShown = () => {
  for (const { element } of allSlots()) park(element);

  syncAll();
};

const isWebview = (element: HTMLElement): element is WebviewElement => 'loadURL' in element;

const LOAD_CHECK_MS = 1000;
const LOAD_TRIES = 5;

// Views whose page has loaded once, which a view Chrome never gave a browser never joins.
const loadedViews = new WeakSet<WebviewElement>();
const veils = new WeakMap<WebviewElement, ReturnType<typeof setTimeout>>();

const VEIL_MS = 800;

const unveil = (element: WebviewElement) => {
  clearTimeout(veils.get(element));
  element.toggleTransparent(false);
};

// Chrome paints white between pages, so a view goes unseen while it navigates and the pane's own
// background, in the theme, shows instead: until the page loads, or a moment at most.
const watchLoads = (element: WebviewElement) => {
  element.on('dom-ready', ({ detail }) => {
    if (typeof detail !== 'string' || detail.startsWith('about:')) return;

    loadedViews.add(element);
    unveil(element);
  });

  element.on('will-navigate', () => {
    if (!loadedViews.has(element)) return;

    clearTimeout(veils.get(element));
    element.toggleTransparent(true);
    veils.set(
      element,
      setTimeout(() => unveil(element), VEIL_MS),
    );
  });
};

// Only the Electrobun desktop window defines the tag; a normal browser has no inline pane.
const desktopBrowserTag = () =>
  typeof customElements !== 'undefined' && Boolean(customElements.get('electrobun-webview'));

/**
 * Whether this page draws the pane: this computer's own page always, and another instance's only
 * once the host says where this computer is, so that instance's backend can reach it over the link.
 */
export const desktopBrowserSupport = (elsewhere: boolean, paneHost: string | undefined) =>
  desktopBrowserTag() && (!elsewhere || paneHost !== undefined);

/**
 * Whether this page draws a conversation's pane: another instance's page only in a partition this
 * computer made for that instance's chat, and this computer's own page in any other, since a chat
 * of its own whose pane is on another computer is drawn there.
 */
export const drawsHere = (browser: Ticket['browser'], elsewhere: boolean) =>
  (browser?.partition !== undefined && LINKED_PARTITION.test(browser.partition)) === elsewhere;

/**
 * What a view's page can ask of the pane: a link that wants a new window opens a new tab, a
 * page's `window.open` opens a popup tab linked to it, and window.close() closes its tab. A
 * popup's message to a frame of its opener goes to the backend, which answers with the frame's
 * reply, or nothing.
 */
export type ViewHandlers = {
  newWindow: (key: string, url: string, opener?: PopupOpener) => void;
  close: (key: string, tab: string) => void;
  frameMessage: (key: string, message: BrowserFrameInput, signal: AbortSignal) => Promise<unknown>;
};

const newWindowUrl = (event: CustomEvent) => {
  const detail: unknown = event.detail;

  if (typeof detail === 'string') return detail;

  return detail && typeof detail === 'object' && 'url' in detail && typeof detail.url === 'string'
    ? detail.url
    : undefined;
};

const ticketViews = (key: string) => {
  const known = views.get(key);

  if (known) return known;

  const created: TicketViews = { slots: [], pending: new Set() };

  views.set(key, created);

  return created;
};

const findSlot = (key: string, match: (slot: Slot) => boolean) => views.get(key)?.slots.find(match);

const tabSlot = (key: string, tab: string) => findSlot(key, (slot) => slot.tab === tab);

const popupOf = (key: string, opener: string, handle: string) =>
  findSlot(key, ({ link }) => link?.tab === opener && link.handle === handle);

/** A relayed message waiting for its sender's page to confirm it, by the token it was given. */
type Check = { element: WebviewElement; deliver: () => void; timer: ReturnType<typeof setTimeout> };

const checks = new Map<string, Check>();

// A page that posts and then closes, as a sign-in popup does, keeps its tab until it has confirmed.
const closing = new Map<WebviewElement, () => void>();

const CHECK_MS = 2000;

const checking = (element: WebviewElement) =>
  [...checks.values()].some((check) => check.element === element);

const finish = (token: string, confirmed: boolean) => {
  const check = checks.get(token);

  if (!check) return;

  checks.delete(token);
  clearTimeout(check.timer);

  if (confirmed) check.deliver();

  const close = closing.get(check.element);

  if (close && !checking(check.element)) {
    closing.delete(check.element);
    close();
  }
};

/**
 * Delivers a page's message once the page in its view confirms it sent it. Any page can call the
 * host bridge itself, so the origin a message reports counts only when its document confirms it.
 */
const relay = (from: Slot, message: RelayedMessage, deliver: () => void) => {
  const token = crypto.randomUUID().replaceAll('-', '');

  checks.set(token, {
    element: from.element,
    deliver,
    timer: setTimeout(() => finish(token, false), CHECK_MS),
  });
  from.element.executeJavascript(confirmScript(message, token));
};

/** Tells a popup's opener its window closed, and forgets the link. */
const unlink = (key: string, slot: Slot) => {
  const { link } = slot;

  if (!link) return;

  slot.link = undefined;
  tabSlot(key, link.tab)?.element.executeJavascript(popupClosedScript(link.handle));
};

const closeTab = (key: string, slot: Slot, handlers: ViewHandlers) => {
  const { tab, element } = slot;

  if (!tab) return;

  const close = () => {
    if (slot.tab === tab) unlink(key, slot);

    handlers.close(key, tab);
  };

  if (checking(element)) closing.set(element, close);
  else close();
};

type Opening = Extract<PageMessage, { type: 'visor:window-open' }>;

// A popup the pane couldn't open reads as closed, as a blocked one would soon after.
const openPopup = (
  key: string,
  opener: Slot,
  tab: string,
  { id, url, frames }: Opening,
  handlers: ViewHandlers,
) => {
  handlers.newWindow(key, url, { tab, handle: id, frames: openerFrames(url, frames) });

  if (!popupOf(key, tab, id)) opener.element.executeJavascript(popupClosedScript(id));
};

// Each delivery holds a DevTools connection, so a popup has one in flight and the rest are dropped.
// Firebase's handler sends one at a time and retries.
const sending = new Set<WebviewElement>();

/**
 * How long a message has, from reaching the pane to its answer, confirmation included. Firebase's
 * handler gives up 3 s after the preload's acknowledgement, which is sent as the message leaves the
 * page, and sends again; a delivery still running is cancelled just before, so the retry gets
 * through.
 */
const FRAME_MS = 2800;

/**
 * Sends a popup page's message to a frame of its opener, only when the frame has the page's own
 * origin and the page confirms it sent it from there. The backend checks both origins again with
 * Chrome before it delivers, and the reply goes back only to the page that sent it.
 */
const toFrame = (key: string, slot: Slot, message: FrameMessage, handlers: ViewHandlers) => {
  const { link, tab, element } = slot;
  const frame = link?.frames[message.frame];
  const target = message.targetOrigin === '*' || message.targetOrigin === frame?.origin;
  const refused = !link || !tab || !frame || frame.origin !== message.origin || !target;

  if (refused || sending.has(element)) {
    element.executeJavascript(frameReplyScript(message, undefined));

    return;
  }

  const answer = (reply: unknown) => {
    if (slot.tab === tab) element.executeJavascript(frameReplyScript(message, reply));
  };

  const cancel = new AbortController();
  const timer = setTimeout(() => cancel.abort(), FRAME_MS);

  relay(slot, message, () => {
    if (slot.link !== link || sending.has(element) || cancel.signal.aborted) {
      clearTimeout(timer);
      answer(undefined);

      return;
    }

    sending.add(element);
    handlers
      .frameMessage(
        key,
        {
          popup: tab,
          opener: link.tab,
          frame: frame.href,
          origin: frame.origin,
          data: message.data,
        },
        cancel.signal,
      )
      .then(answer, () => answer(undefined))
      .finally(() => {
        clearTimeout(timer);
        sending.delete(element);
      });
  });
};

// Messages pass only between a popup and the page whose window.open made it, and only to the
// origin the sender named.
const receive = (
  key: string,
  element: WebviewElement,
  message: PageMessage,
  handlers: ViewHandlers,
) => {
  const slot = findSlot(key, (candidate) => candidate.element === element);
  const tab = slot?.tab;

  if (!slot || !tab) return;

  switch (message.type) {
    // Like Chrome, a page closes only a tab that a page opened; in any other tab it's ignored.
    case 'visor:window-close':
      if (slot.opened) closeTab(key, slot, handlers);

      return;
    case 'visor:window-open':
      return openPopup(key, slot, tab, message, handlers);
    case 'visor:popup-close': {
      const popup = popupOf(key, tab, message.id);

      if (popup) closeTab(key, popup, handlers);

      return;
    }
    case 'visor:popup-message':
      if (popupOf(key, tab, message.id))
        relay(slot, message, () =>
          popupOf(key, tab, message.id)?.element.executeJavascript(fromOpenerScript(message)),
        );

      return;
    case 'visor:opener-message': {
      const { link } = slot;

      if (link)
        relay(slot, message, () => {
          if (slot.link === link)
            tabSlot(key, link.tab)?.element.executeJavascript(
              fromPopupScript(link.handle, message),
            );
        });

      return;
    }
    case 'visor:frame-message':
      return toFrame(key, slot, message, handlers);
    case 'visor:confirm':
      if (checks.get(message.token)?.element === element) finish(message.token, true);
  }
};

const create = (
  key: string,
  html: string,
  handlers: ViewHandlers,
  { preload, profile }: Pick<Slot, 'preload' | 'profile'>,
) => {
  const element = document.createElement('electrobun-webview');

  if (!isWebview(element)) return undefined;

  element.setAttribute('renderer', 'cef');
  // Unseen until its first page loads, so a view Chrome never gave a browser never shows blank.
  element.setAttribute('transparent', '');
  element.setAttribute('sandbox', '');
  element.setAttribute('partition', profile);
  element.setAttribute('masks', MASKS);
  element.setAttribute('html', html);
  element.setAttribute('preload', preload);
  Object.assign(element.style, { position: 'fixed', ...PARKED });
  document.body.append(element);
  watchLoads(element);
  keepBrowserProfile(key, profile);
  element.on('new-window-open', (event) => {
    const url = newWindowUrl(event);

    if (url && /^https?:/.test(url)) handlers.newWindow(key, url);
  });
  element.on('host-message', (event) => {
    const message = pageMessage(event.detail);

    if (message) receive(key, element, message, handlers);
  });
  watchOverlays();
  window.addEventListener('pagehide', parkShown);

  return element;
};

const theme = () => startTheme(getComputedStyle(document.documentElement));

/**
 * Electrobun makes the first view in a saved profile before Chrome has opened that profile, gets
 * no browser back and keeps the view anyway, blank for good: the backend never finds its start
 * page. Later views in the profile are fine, so a slot whose view hasn't loaded its page in time
 * gets a new view, over the same place. The dead one is parked, as views are never removed.
 */
const replaceDead = (key: string, slot: Slot, handlers: ViewHandlers) => {
  let tries = 0;

  const check = () => {
    if (loadedViews.has(slot.element) || slot.tab === undefined || tries++ >= LOAD_TRIES) return;

    const dead = slot.element;
    const html = startPage(slot.tab, latestServers, theme());
    const fresh = create(key, html, handlers, slot);

    if (!fresh) return;

    const { left, top, width, height } = dead.style;

    Object.assign(fresh.style, { left, top, width, height });
    park(dead);
    dead.loadURL('about:blank');
    slot.element = fresh;
    setTimeout(check, LOAD_CHECK_MS);
  };

  setTimeout(check, LOAD_CHECK_MS);
};

// What a start page shows, so a change to the servers or the theme redraws it.
const startKey = (servers: StartServer[]) =>
  [theme(), ...servers.map((server) => server.url)].join(' ');

// The tab's view, reusing a free one with the same preload and profile before making another. A
// ticket's tabs open once a sync has said which profile is its.
const assign = (
  key: string,
  tab: string,
  servers: StartServer[],
  handlers: ViewHandlers,
  preload = TAB_PRELOAD,
) => {
  const ticket = ticketViews(key);
  const known = ticket.slots.find((slot) => slot.tab === tab);

  if (known) return known;

  const { profile } = ticket;

  if (!profile) return undefined;

  const html = startPage(tab, servers, theme());
  const start = startKey(servers);

  const free = ticket.slots.find(
    (slot) => slot.tab === undefined && slot.preload === preload && slot.profile === profile,
  );

  if (free) {
    free.element.loadHTML(html);

    return Object.assign(free, { tab, start, opened: false, link: undefined });
  }

  const element = create(key, html, handlers, { preload, profile });
  const slot: Slot | undefined = element && { element, preload, profile, tab, start };

  if (slot) {
    ticket.slots.push(slot);
    replaceDead(key, slot, handlers);
  }

  return slot;
};

const TAB_PRELOAD = viewPreload();

const MAX_POPUP_VIEWS = 4;

/**
 * The frames a popup's view can carry. Views are never removed and each frame list needs a view of
 * its own, so past a few a page opening popups over and over gets one with none, where its
 * messages to frames go nowhere.
 */
const popupFrames = (ticket: TicketViews, frames: OpenerFrame[]) => {
  const preload = viewPreload(frames);

  const free = ticket.slots.some(
    (slot) => slot.tab === undefined && slot.preload === preload && slot.profile === ticket.profile,
  );

  const popups = ticket.slots.filter((slot) => slot.preload !== TAB_PRELOAD).length;

  return free || popups < MAX_POPUP_VIEWS ? frames : [];
};

type BrowserTabs = { id: string; tabs: { id: string; url: string }[]; active: string };

const browserTabs = (browser: NonNullable<Ticket['browser']>): BrowserTabs => ({
  id: browser.id,
  tabs: browser.tabs ?? [{ id: browser.id, url: browser.url }],
  active: browser.active ?? browser.id,
});

// A closed browser keeps its profile, so the next one in these views is still signed in.
const free = (key: string, ticket: TicketViews, browser: BrowserTabs | undefined) => {
  const ids = new Set(browser?.tabs.map((tab) => tab.id) ?? []);

  for (const slot of ticket.slots) {
    if (slot.tab === undefined || ids.has(slot.tab) || ticket.pending.has(slot.tab)) continue;

    const { tab } = slot;

    unlink(key, slot);

    for (const popup of ticket.slots)
      if (popup.link?.tab === tab) popup.element.executeJavascript(OPENER_CLOSED_SCRIPT);

    slot.element.loadURL('about:blank');
    park(slot.element);
    Object.assign(slot, { tab: undefined, start: undefined });
  }

  if (!browser) Object.assign(ticket, { active: undefined, browserId: undefined });
};

/**
 * The profile a ticket's views use. On another instance's page it's the partition this computer
 * made for that instance's chat. At home a board can't name one, and no ticket's own profile may
 * pass for a linked one.
 */
const viewProfile = (ticket: Ticket, folders: ReadonlySet<string>, elsewhere: boolean) => {
  if (!drawsHere(ticket.browser, elsewhere)) return undefined;

  if (elsewhere) return ticket.browser?.partition;

  const profile = browserProfile(ticket, folders);

  return LINKED_PARTITION.test(profile) ? undefined : profile;
};

/**
 * Gives each ticket's tabs a view, frees the ones closed tabs left, clears a removed ticket's or
 * project's profile, and refreshes start pages when the local servers they list or the theme
 * change. `projects` are the folders of the owner's projects. `gone` is what the backend's board
 * says no longer exists; until it has answered, no conversation's profile is cleared. `elsewhere`
 * is another instance's page, whose keys and projects aren't this computer's.
 */
export const syncDesktopBrowsers = (
  tickets: Ticket[],
  servers: StartServer[],
  handlers: ViewHandlers,
  projects: readonly string[],
  gone: GoneConversations | undefined,
  elsewhere: boolean,
) => {
  latestServers = servers;

  const folders = new Set(projects);

  const wanted = new Map(
    tickets.flatMap((ticket) => {
      const profile = viewProfile(ticket, folders, elsewhere);

      return ticket.browser && profile
        ? [[ticket.key, { ...browserTabs(ticket.browser), profile }] as const]
        : [];
    }),
  );

  for (const [key, { id, tabs, active, profile }] of wanted) {
    const ticket = ticketViews(key);

    Object.assign(ticket, { browserId: id, profile });

    for (const tab of tabs) {
      ticket.pending.delete(tab.id);

      const slot = assign(key, tab.id, servers, handlers);

      // A tab still on its start page shows the servers running now, in the theme on now.
      if (slot && !tab.url && slot.start !== startKey(servers)) {
        slot.element.loadHTML(startPage(tab.id, servers, theme()));
        slot.start = startKey(servers);
      }
    }

    ticket.active = active;
  }

  for (const [key, ticket] of views) free(key, ticket, wanted.get(key));

  // That instance's keys and projects aren't this computer's, so nothing here is its to clear.
  if (!elsewhere) dropBrowserProfiles(gone, new Set(wanted.keys()), folders);
};

/**
 * Signs out of every site in a ticket's browser: clears its profile, which other tickets and chats
 * in its project share, and reloads every page showing in that profile.
 */
export const signOutDesktopBrowser = (key: string) => {
  const profile = views.get(key)?.profile;

  if (!profile) return;

  desktopBridge()?.clearBrowser(profile);

  for (const slot of allSlots()) if (slot.profile === profile && slot.tab) slot.element.reload();
};

/**
 * A new tab's view, shown at once while the backend learns about it. A tab a page opened is one
 * that page's window.close() can close, and one its `window.open` made is linked to it as a popup.
 */
export const openDesktopTab = (
  key: string,
  browserId: string,
  handlers: ViewHandlers,
  opened = false,
  opener?: PopupOpener,
) => {
  const tab = `${browserId}-${crypto.randomUUID().slice(0, 8)}`;
  const ticket = ticketViews(key);

  ticket.pending.add(tab);

  const link = opener && { ...opener, frames: popupFrames(ticket, opener.frames) };
  const slot = assign(key, tab, latestServers, handlers, link && viewPreload(link.frames));

  if (slot) Object.assign(slot, { opened, link });

  ticket.active = tab;

  return tab;
};

/** How many of the ticket's tabs pages opened themselves, counting ones still being added. */
export const pageOpenedTabs = (key: string) =>
  views.get(key)?.slots.filter((slot) => slot.tab !== undefined && slot.opened).length ?? 0;

/** A new tab the backend turned down: the next sync frees its view. */
export const forgetDesktopTab = (key: string, tab: string) => {
  ticketViews(key).pending.delete(tab);
};

/** The ticket's open browser, for a tab opened from outside its pane. */
export const desktopBrowserId = (key: string) => views.get(key)?.browserId;

const activeSlot = (key: string) => {
  const ticket = views.get(key);

  return ticket?.slots.find((slot) => slot.tab !== undefined && slot.tab === ticket.active);
};

export const desktopBrowserView = (key: string, tab?: string) =>
  tab ? views.get(key)?.slots.find((slot) => slot.tab === tab)?.element : activeSlot(key)?.element;

// The slot's place while it shows. Electrobun drops a frame with no area and leaves the view where
// it was, so a slot that's hidden, as Suspense hides a pane, or already gone parks the view.
const shownRect = (slot?: HTMLElement) => {
  const rect = slot?.getBoundingClientRect();

  return rect && rect.width > 0 && rect.height > 0 ? rect : undefined;
};

/**
 * Puts a tab's view over the pane's slot and parks the rest; no slot, or one that isn't showing,
 * parks them all. The pane says which tab it shows, so a refresh that hasn't caught up can't swap
 * the view under it.
 */
export const placeDesktopBrowser = (key: string, slot?: HTMLElement, tab?: string) => {
  const active = tab
    ? views.get(key)?.slots.find((candidate) => candidate.tab === tab)
    : activeSlot(key);

  const rect = shownRect(slot);

  for (const other of views.get(key)?.slots ?? [])
    if (other !== active || !rect) park(other.element);

  if (!active || !rect) return;

  Object.assign(active.element.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
};

/**
 * Keeps a tab's view over the pane's slot as it moves, until the returned cleanup parks it. A
 * column opening beside the slot, like the device panel's, or the sidebar folding moves it without
 * resizing it, so the `columns` around it are watched too.
 */
export const followDesktopSlot = (
  key: string,
  slot: HTMLElement,
  tab: string,
  columns: Iterable<Element>,
) => {
  const place = () => placeDesktopBrowser(key, slot, tab);
  const observer = new ResizeObserver(place);

  observer.observe(slot);

  for (const column of columns) observer.observe(column);

  window.addEventListener('resize', place);
  place();

  return () => {
    observer.disconnect();
    window.removeEventListener('resize', place);
    placeDesktopBrowser(key);
  };
};
