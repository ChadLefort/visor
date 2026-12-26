import { LINKED_PARTITION } from '@visor/shared/browser/browser-partition';
import type { BrowserFrameInput } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import * as z from 'zod/mini';
import { createStore, useStore } from 'zustand';

import { paneWindow } from '~/web/panes/window/pane-window';
import { desktopBridge } from '~/web/shared/desktop-bridge';

import { cutSlices, sliceLayer, SLICES } from './holes';
import {
  confirmScript,
  frameReplyScript,
  fromOpenerScript,
  fromPopupScript,
  OPENER_CLOSED_SCRIPT,
  openerFrames,
  pageMessage,
  popupClosedScript,
  viewPreload,
} from './popups';
import type { FrameMessage, OpenerFrame, PageMessage, RelayedMessage } from './popups';
import { browserProfile, dropBrowserProfiles, keepBrowserProfile } from './profiles';
import type { GoneConversations } from './profiles';
import { startPage } from './start-page';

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
  openDevTools: () => void;
  toggleDevTools: () => void;
  syncDimensions: (force?: boolean) => void;
  executeJavascript: (js: string) => void;
  on: (
    event: 'new-window-open' | 'host-message' | 'dom-ready' | 'will-navigate',
    listener: (event: CustomEvent) => void,
  ) => void;
};

type PopupOpener = { tab: string; handle: string; frames: OpenerFrame[] };

export type BrowserEngine = 'cef' | 'native';

// Electrobun fixes a view's preload and profile when it makes it, so reuse needs both to match.
type Slot = {
  element: WebviewElement;
  cef?: WebviewElement;
  webkit?: WebviewElement;
  preload: string;
  profile: string;
  tab?: string;
  opened?: boolean;
  link?: PopupOpener;
};

// Removing an embedded CEF view can close the whole window, so views are only parked offscreen.
type TicketViews = {
  slots: Slot[];
  active?: string;
  pending: Set<string>;
  browserId?: string;
  profile?: string;
};

const views = new Map<string, TicketViews>();

const PARKED = { left: '-20000px', top: '0px', width: '1280px', height: '800px' };

const park = (element: WebviewElement) => Object.assign(element.style, PARKED);

const OVERLAYS =
  '[data-placement],[role="tooltip"],[role="dialog"],[role="alertdialog"],[role="menu"],.pane-picker[data-over]';

// The native view can't be dimmed, so a modal's backdrop is cut out too, found by its viewport size.
const BACKDROP = '[data-rac][style*="--visual-viewport-height"]';

const MASKS = `${OVERLAYS},${BACKDROP}`;

const allSlots = () => [...views.values()].flatMap((ticket) => ticket.slots);

const syncAll = () => {
  cutSlices(document.querySelectorAll(OVERLAYS));

  for (const { element } of allSlots()) element.syncDimensions(true);
};

const masked = (node: Node) =>
  node instanceof HTMLElement ? [node, ...node.querySelectorAll<HTMLElement>(MASKS)] : [];

// Electrobun only resends mask regions when the view moves, so overlays opening over it force a sync.
let overlays: MutationObserver | undefined;
let resizes: ResizeObserver | undefined;

// A sheet that slides in is measured part way off screen, so the end of its animation syncs again.
const settled = ({ target }: Event) => {
  if (target instanceof Element && (target.closest(MASKS) ?? target.querySelector(MASKS))) {
    syncAll();
  }
};

let frame: number | undefined;

// React Aria moves a popover on resize and scroll without resizing it, so those sync once a frame.
const syncNextFrame = () => {
  frame ??= requestAnimationFrame(() => {
    frame = undefined;
    syncAll();
  });
};

const watchOverlays = () => {
  resizes ??= new ResizeObserver(syncAll);

  overlays ??= new MutationObserver((records) => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        for (const element of masked(node)) resizes?.observe(element);
      }

      for (const node of record.removedNodes) {
        for (const element of masked(node)) resizes?.unobserve(element);
      }
    }

    syncAll();
  });
  sliceLayer();
  overlays.observe(document.body, { childList: true });
  document.addEventListener('animationend', settled, true);
  document.addEventListener('transitionend', settled, true);
  window.addEventListener('resize', syncNextFrame, { passive: true });
  document.addEventListener('scroll', syncNextFrame, { capture: true, passive: true });
};

// Views outlive a leaving page, and Electrobun's frame timer won't run again, so send it here.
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

// Chrome paints white between pages, so a navigating view goes transparent and the pane shows.
const watchLoads = (key: string, element: WebviewElement) => {
  element.on('dom-ready', ({ detail }) => {
    if (typeof detail !== 'string' || detail.startsWith('about:')) return;

    loadedViews.add(element);
    unveil(element);
    noteLoad(key, element, detail);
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

const desktopBrowserTag = () =>
  typeof customElements !== 'undefined' && Boolean(customElements.get('electrobun-webview'));

export const desktopBrowserSupport = (elsewhere: boolean, paneHost: string | undefined) =>
  desktopBrowserTag() &&
  desktopBridge()?.capabilities.pane !== false &&
  (!elsewhere || paneHost !== undefined);

export const drawsHere = (browser: Ticket['browser'], elsewhere: boolean) =>
  (browser?.partition !== undefined && LINKED_PARTITION.test(browser.partition)) === elsewhere;

export type ViewHandlers = {
  newWindow: (key: string, url: string, opener?: PopupOpener) => void;
  close: (key: string, tab: string) => void;
  frameMessage: (key: string, message: BrowserFrameInput, signal: AbortSignal) => Promise<unknown>;
};

const NewWindowDetailSchema = z.union([z.string(), z.object({ url: z.string() })]);

const newWindowUrl = (event: CustomEvent) => {
  const detail = NewWindowDetailSchema.safeParse(event.detail);

  if (!detail.success) return undefined;

  return typeof detail.data === 'string' ? detail.data : detail.data.url;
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

const tabKey = (key: string, tab: string) => `${key}/${tab}`;

type TabPlace = { at: 'start' | 'opening' | 'page'; url: string };

const places = createStore<Record<string, TabPlace>>()(() => ({}));

const setPlace = (key: string, tab: string, place: TabPlace) =>
  places.setState({ [tabKey(key, tab)]: place });

const forgetPlace = (key: string, tab: string) => {
  const { [tabKey(key, tab)]: _, ...rest } = places.getState();

  places.setState(rest, true);
};

const noteLoad = (key: string, element: WebviewElement, url: string) => {
  const tab = findSlot(key, (slot) => slot.element === element)?.tab;

  if (!tab) return;

  if (!url.startsWith('views:')) setPlace(key, tab, { at: 'page', url });
  else if (places.getState()[tabKey(key, tab)]?.at === 'page') {
    setPlace(key, tab, { at: 'start', url: '' });
  }
};

export const expectPage = (key: string, tab: string, url: string) =>
  setPlace(key, tab, { at: 'opening', url });

export const openInTab = (key: string, tab: string, url: string) => {
  const view = desktopBrowserView(key, tab);

  if (!view) return false;

  expectPage(key, tab, url);
  view.loadURL(url);

  return true;
};

export const useTabAddress = (key: string, tab: string, known: string) => {
  const place = useStore(places, (state) => state[tabKey(key, tab)]);

  if (place?.at === 'start') return '';

  return known || place?.url || '';
};

const popupOf = (key: string, opener: string, handle: string) =>
  findSlot(key, ({ link }) => link?.tab === opener && link.handle === handle);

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

// Any page can call the host bridge itself, so a message counts only once its document confirms it.
const relay = (from: Slot, message: RelayedMessage, deliver: () => void) => {
  const token = crypto.randomUUID().replaceAll('-', '');

  checks.set(token, {
    element: from.element,
    deliver,
    timer: setTimeout(() => finish(token, false), CHECK_MS),
  });
  from.element.executeJavascript(confirmScript(message, token));
};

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

// Each delivery holds a DevTools connection, so a popup has one in flight; Firebase retries the rest.
const sending = new Set<WebviewElement>();

// Firebase's handler resends 3 s after the preload's acknowledgement, so cancel just before.
const FRAME_MS = 2800;

// The backend checks both origins again with Chrome before it delivers.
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
      if (popupOf(key, tab, message.id)) {
        relay(slot, message, () =>
          popupOf(key, tab, message.id)?.element.executeJavascript(fromOpenerScript(message)),
        );
      }

      return;
    case 'visor:opener-message': {
      const { link } = slot;

      if (link) {
        relay(slot, message, () => {
          if (slot.link === link) {
            tabSlot(key, link.tab)?.element.executeJavascript(
              fromPopupScript(link.handle, message),
            );
          }
        });
      }

      return;
    }
    case 'visor:frame-message':
      return toFrame(key, slot, message, handlers);
    case 'visor:confirm':
      if (checks.get(message.token)?.element === element) finish(message.token, true);
  }
};

type Page = { html: string } | { url: string };

const create = (
  key: string,
  page: Page,
  handlers: ViewHandlers,
  { preload, profile }: Pick<Slot, 'preload' | 'profile'>,
  engine: BrowserEngine = 'cef',
) => {
  const element = document.createElement('electrobun-webview');

  if (!isWebview(element)) return undefined;

  element.setAttribute('renderer', engine);

  // Unseen until its first page loads, so a view Chrome never gave a browser never shows blank.
  if (engine === 'cef') element.setAttribute('transparent', '');

  element.setAttribute('sandbox', '');
  element.setAttribute('partition', profile);
  element.setAttribute('masks', `${SLICES},${BACKDROP}`);

  if ('html' in page) element.setAttribute('html', page.html);
  else element.setAttribute('src', page.url);

  element.setAttribute('preload', preload);
  Object.assign(element.style, { position: 'fixed', ...PARKED });
  document.body.append(element);
  watchLoads(key, element);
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

// Electrobun's first view in a saved profile can start before Chrome opens it and stay blank.
const replaceDead = (key: string, slot: Slot, handlers: ViewHandlers) => {
  let tries = 0;

  const check = () => {
    if (
      slot.cef ||
      loadedViews.has(slot.element) ||
      slot.tab === undefined ||
      tries++ >= LOAD_TRIES
    ) {
      return;
    }

    const dead = slot.element;
    const html = startPage(slot.tab);
    const fresh = create(key, { html }, handlers, slot);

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

const assign = (key: string, tab: string, handlers: ViewHandlers, preload = TAB_PRELOAD) => {
  const ticket = ticketViews(key);
  const known = ticket.slots.find((slot) => slot.tab === tab);

  if (known) return known;

  const { profile } = ticket;

  if (!profile) return undefined;

  const html = startPage(tab);

  const free = ticket.slots.find(
    (slot) => slot.tab === undefined && slot.preload === preload && slot.profile === profile,
  );

  if (free) {
    free.element.loadHTML(html);

    return Object.assign(free, { tab, opened: false, link: undefined });
  }

  const element = create(key, { html }, handlers, { preload, profile });
  const slot: Slot | undefined = element && { element, preload, profile, tab };

  if (slot) {
    ticket.slots.push(slot);
    replaceDead(key, slot, handlers);
  }

  return slot;
};

const TAB_PRELOAD = viewPreload();

const MAX_POPUP_VIEWS = 4;

// Views are never removed and each frame list needs its own, so past a few, popups get none.
const popupFrames = (ticket: TicketViews, frames: OpenerFrame[]) => {
  const preload = viewPreload(frames);

  const free = ticket.slots.some(
    (slot) => slot.tab === undefined && slot.preload === preload && slot.profile === ticket.profile,
  );

  const popups = ticket.slots.filter((slot) => slot.preload !== TAB_PRELOAD).length;

  return free || popups < MAX_POPUP_VIEWS ? frames : [];
};

// A closed browser keeps its profile, so the next one in these views is still signed in.
const free = (key: string, ticket: TicketViews, browser: Ticket['browser']) => {
  const ids = new Set(browser?.tabs.map((tab) => tab.id) ?? []);

  for (const slot of ticket.slots) {
    if (slot.tab === undefined || ids.has(slot.tab) || ticket.pending.has(slot.tab)) continue;

    const { tab } = slot;

    showCef(key, slot);
    unlink(key, slot);

    for (const popup of ticket.slots) {
      if (popup.link?.tab === tab) popup.element.executeJavascript(OPENER_CLOSED_SCRIPT);
    }

    slot.element.loadURL('about:blank');
    park(slot.element);
    forgetPlace(key, tab);
    slot.tab = undefined;
  }

  if (!browser) Object.assign(ticket, { active: undefined, browserId: undefined });
};

// At home no ticket's own profile may pass for a linked one.
const viewProfile = (ticket: Ticket, directories: ReadonlySet<string>, elsewhere: boolean) => {
  if (!drawsHere(ticket.browser, elsewhere)) return undefined;

  if (elsewhere) return ticket.browser?.partition;

  const profile = browserProfile(ticket, directories);

  return LINKED_PARTITION.test(profile) ? undefined : profile;
};

export const syncDesktopBrowsers = (
  tickets: Ticket[],
  handlers: ViewHandlers,
  projects: readonly string[],
  gone: GoneConversations | undefined,
  elsewhere: boolean,
) => {
  const directories = new Set(projects);

  const wanted = new Map(
    tickets.flatMap((ticket) => {
      const profile = viewProfile(ticket, directories, elsewhere);

      return ticket.browser && profile
        ? [[ticket.key, { ...ticket.browser, profile }] as const]
        : [];
    }),
  );

  for (const [key, { id, tabs, active, profile }] of wanted) {
    const ticket = ticketViews(key);

    Object.assign(ticket, { browserId: id, profile });

    for (const tab of tabs) {
      ticket.pending.delete(tab.id);
      assign(key, tab.id, handlers);
    }

    ticket.active = active;
  }

  for (const [key, ticket] of views) free(key, ticket, wanted.get(key));

  if (!elsewhere) dropBrowserProfiles(gone, new Set(wanted.keys()), directories);
};

export const signOutDesktopBrowser = (key: string) => {
  const profile = views.get(key)?.profile;

  if (!profile) return;

  desktopBridge()?.clearBrowser(profile);

  for (const slot of allSlots()) if (slot.profile === profile && slot.tab) slot.element.reload();
};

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
  const slot = assign(key, tab, handlers, link && viewPreload(link.frames));

  if (slot) Object.assign(slot, { opened, link });

  ticket.active = tab;

  return tab;
};

export const pageOpenedTabs = (key: string) =>
  views.get(key)?.slots.filter((slot) => slot.tab !== undefined && slot.opened).length ?? 0;

export const forgetDesktopTab = (key: string, tab: string) => {
  ticketViews(key).pending.delete(tab);
  forgetPlace(key, tab);
};

export const desktopBrowserId = (key: string) => views.get(key)?.browserId;

const activeSlot = (key: string) => {
  const ticket = views.get(key);

  return ticket?.slots.find((slot) => slot.tab !== undefined && slot.tab === ticket.active);
};

export const desktopBrowserView = (key: string, tab?: string) =>
  tab ? views.get(key)?.slots.find((slot) => slot.tab === tab)?.element : activeSlot(key)?.element;

const engines = createStore<Record<string, BrowserEngine>>()(() => ({}));

export const useTabEngine = (key: string, tab: string): BrowserEngine =>
  useStore(engines, (state) => state[tabKey(key, tab)] ?? 'cef');

const showInPlaceOf = (shown: WebviewElement, hidden: WebviewElement) => {
  const { left, top, width, height } = hidden.style;

  Object.assign(shown.style, { left, top, width, height });
  park(hidden);
};

const showCef = (key: string, slot: Slot) => {
  if (!slot.tab || !slot.cef) return;

  const webkit = slot.element;

  showInPlaceOf(slot.cef, webkit);
  webkit.loadURL('about:blank');
  Object.assign(slot, { element: slot.cef, cef: undefined, webkit });
  engines.setState({ [tabKey(key, slot.tab)]: 'cef' });
};

const showWebkit = (key: string, slot: Slot, url: string, handlers: ViewHandlers) => {
  if (!slot.tab || slot.cef) return;

  const webkit = slot.webkit ?? create(key, { url }, handlers, slot, 'native');

  if (!webkit) return;

  if (slot.webkit) webkit.loadURL(url);

  showInPlaceOf(webkit, slot.element);
  Object.assign(slot, { element: webkit, cef: slot.element, webkit: undefined });
  engines.setState({ [tabKey(key, slot.tab)]: 'native' });
};

// Electrobun 2.0.6's toggle crashes the app while WebKit's inspector is open (it sends a message to
// the BOOL isVisible returns), so a WebKit tab only opens it, in its own window, which closes it.
export const toggleTabDevTools = (key: string, tab: string) => {
  const slot = tabSlot(key, tab);

  if (slot?.cef) slot.element.openDevTools();
  else slot?.element.toggleDevTools();
};

export const switchTabEngine = (
  key: string,
  tab: string,
  engine: BrowserEngine,
  url: string,
  handlers: ViewHandlers,
) => {
  const slot = tabSlot(key, tab);

  if (!slot) return;

  if (engine === 'cef') showCef(key, slot);
  else showWebkit(key, slot, url, handlers);
};

// Electrobun drops a frame with no area and leaves the view in place, so a hidden slot must park it.
const shownRect = (slot?: HTMLElement) => {
  // oxlint-disable-next-line visor/comments -- a pane keeps its size behind another tab, and fades before it is hidden
  if (!slot || slot.closest('.pane[inert]')) return undefined;

  const rect = slot.getBoundingClientRect();

  return rect.width > 0 && rect.height > 0 ? rect : undefined;
};

// The pane says which tab it shows, so a stale refresh can't swap the view under it.
const placeDesktopBrowser = (key: string, slot?: HTMLElement, tab?: string) => {
  const active = tab
    ? views.get(key)?.slots.find((candidate) => candidate.tab === tab)
    : activeSlot(key);

  const rect = shownRect(slot);

  for (const other of views.get(key)?.slots ?? []) {
    if (other !== active || !rect) park(other.element);
  }

  if (!active || !rect) return;

  Object.assign(active.element.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
};

// A column opening or the sidebar folding moves the slot without resizing it, so watch `columns`.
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

  const offPanes = paneWindow.subscribe(() =>
    requestAnimationFrame(() => {
      place();

      const moving = slot.closest('.pane')?.getAnimations() ?? [];

      void Promise.allSettled(moving.map(({ finished }) => finished)).then(place);
    }),
  );

  return () => {
    observer.disconnect();
    offPanes();
    window.removeEventListener('resize', place);
    placeDesktopBrowser(key);
  };
};
