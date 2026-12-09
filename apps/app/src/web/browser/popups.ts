import { BROWSER_FRAME_BODY_BYTES } from '@visor/shared/chats/conversation';
import { WebUrlSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

/**
 * Electrobun's CEF cancels every popup and reports it as a new-window event, so `window.open`
 * returns null and the page it opens has no `window.opener`. Sign-in popups need both, so each
 * view's preload stands in for them: a page's `window.open` hands back a window handle and asks the
 * pane for a tab, and a page in that tab gets a `window.opener`. Their `postMessage` calls travel
 * through the pane, which only links a popup to the page that opened it.
 *
 * A popup's opener also lists its frames, as the opening page saw them when it called
 * `window.open`, built into the popup view's preload so they're there before any page script runs.
 * A frame of the popup page's own origin shows its address and takes messages with one message
 * port, as Firebase's sign-in handler needs to hand its result to the opener's hidden frame. The
 * pane delivers those inside that frame, through Chrome's DevTools.
 */

const CLOSE = 'visor:window-close';
const OPEN = 'visor:window-open';
const POPUP_CLOSE = 'visor:popup-close';
const POPUP_MESSAGE = 'visor:popup-message';
const OPENER_MESSAGE = 'visor:opener-message';
const CONFIRM = 'visor:confirm';
const FRAME_MESSAGE = 'visor:frame-message';

/** The pane can't share live objects between tabs, and a page sends nothing this large. */
const MAX_MESSAGE = 1_000_000;

const MAX_FRAMES = 50;

const MAX_FRAME_URL = 4096;

// oxlint-disable-next-line visor/comments -- the backend caps the whole request body
/**
 * A frame's message goes through the backend in one request, beside the frame's address and origin,
 * so it fits in what's left; a sign-in's is a few KB.
 */
const MAX_FRAME_MESSAGE = BROWSER_FRAME_BODY_BYTES - 2 * MAX_FRAME_URL - 1024;

const literal = (value: string) => JSON.stringify(value);

const PAGE_BRIDGE = `
  if (window !== window.top) return;
  const send = window.__electrobunSendToHost;
  if (typeof send !== 'function') return;
  const host = (message) => send(message);
  // CEF hands window.close() to the window holding the view, which closing then hides.
  window.close = () => host({ type: ${literal(CLOSE)} });
  const randomId = () =>
    Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const doc = randomId();
  // The page's real origin, read before its scripts run. A page its server sandboxed has an opaque
  // one, "null", though its location still names the site, so it can't speak for that site.
  const own = window.origin;
  const opaque = own === 'null';
  const targetOf = (value) => {
    const target = value === undefined ? '/' : String(value);
    if (target === '*') return '*';
    if (target === '/') return own;
    try {
      return new URL(target).origin;
    } catch {
      throw new DOMException('Invalid target origin: ' + target, 'SyntaxError');
    }
  };
  // postMessage's arguments: a target origin and transfer list, or an options object.
  const postArgs = (options, transfer) => {
    const named = options !== null && typeof options === 'object';
    const moved = Array.from((named ? options.transfer : transfer) ?? []);
    return { moved, targetOrigin: targetOf(named ? options.targetOrigin : options) };
  };
  const unmovable = () => new DOMException('Visor passes only plain data between tabs.', 'DataCloneError');
  const post = (fields, data, options, transfer) => {
    const { moved, targetOrigin } = postArgs(options, transfer);
    if (moved.length) throw unmovable();
    if (!opaque) host({ ...fields, doc, origin: own, targetOrigin, data });
  };
  const deliver = (source, data, origin) => {
    const event = new MessageEvent('message', { data, origin });
    Object.defineProperty(event, 'source', { value: source });
    window.dispatchEvent(event);
  };
  const handles = new Map();
  // A message for one origin reaches only a page really at it, never one with an opaque origin.
  const reaches = (target) => target === '*' || target === own;
  // Where the page's frames are, read from each one where its origin allows and from its element
  // otherwise. A frame just made still shows a blank page while its own loads, as Firebase's does
  // when it opens its first popup, so its element says where it's going. Only web addresses count;
  // the pane checks them again.
  const web = (url) => typeof url === 'string' && /^https?:/i.test(url);
  const elementUrl = (frame) => {
    const element = Array.from(document.querySelectorAll('iframe, frame')).find((item) => item.contentWindow === frame);
    return element ? element.src : null;
  };
  const frameUrl = (frame) => {
    let url = null;
    try {
      url = frame.location.href;
    } catch {
      url = null;
    }
    if (!web(url)) url = elementUrl(frame);
    return web(url) && url.length <= ${MAX_FRAME_URL} ? url : null;
  };
  const framesNow = () =>
    Array.from({ length: Math.min(window.frames.length, ${MAX_FRAMES}) }, (_, index) => frameUrl(window.frames[index]));
  const nativeOpen = window.open;
  const NO_OPENER = /(?:^|[\\s,])no(?:opener|referrer)(?:\\s*=\\s*(?:1|yes|true))?\\s*(?:,|$)/i;
  const popupUrl = (url, target, features) => {
    if (url === undefined || url === null || String(url) === '') return;
    if (['_self', '_parent', '_top'].includes(String(target ?? '_blank').toLowerCase())) return;
    if (NO_OPENER.test(String(features ?? ''))) return;
    try {
      const address = new URL(String(url), location.href);
      return /^https?:$/.test(address.protocol) ? address.href : undefined;
    } catch {
      return;
    }
  };
  // Chromium's own popup blocker never sees a window that becomes a tab, so the same rule is kept
  // here: a page opens one only while the owner is acting on it.
  // The browser's own answer, taken before the page's scripts run, so a page that redefines
  // userActivation still gets the real one. Without it nothing is opened as a tab. A page can still
  // send the pane an open message itself, which is why the pane also caps the tabs pages open.
  const activation = window.navigator?.userActivation;
  const isActive = activation && Object.getOwnPropertyDescriptor(Object.getPrototypeOf(activation), 'isActive')?.get;
  const apply = Reflect.apply;
  const acting = () => {
    try {
      return isActive ? apply(isActive, activation, []) === true : false;
    } catch {
      return false;
    }
  };
  // Anything a tab can't stand in for, like a page it navigates itself, goes to Chromium as before.
  window.open = function (...args) {
    const url = popupUrl(...args);
    if (!url || !acting()) return nativeOpen.apply(window, args);
    const id = randomId();
    const state = { closed: false };
    const handle = Object.freeze({
      get closed() { return state.closed; },
      close() { if (!state.closed) host({ type: ${literal(POPUP_CLOSE)}, id }); },
      focus() {},
      blur() {},
      postMessage(data, options, transfer) {
        if (!state.closed) post({ type: ${literal(POPUP_MESSAGE)}, id }, data, options, transfer);
      },
    });
    handles.set(id, { handle, state });
    host({ type: ${literal(OPEN)}, id, url, frames: framesNow() });
    return handle;
  };
  const opener = { linked: false, closed: false, window: null };
`;

export type OpenerFrame = { href: string; origin: string } | null;

// A popup's page gets a window.opener, its own top, with the opener's frames. A frame of another
// origin than the page's throws on its location, as in a browser, and takes no messages.
const openerScript = (entries: readonly OpenerFrame[]) => `
  const ports = new Map();
  const MessagePortClass = MessagePort;
  const frameOf = (entry, index) => Object.freeze({
    get location() {
      if (!entry) throw new DOMException('Blocked a frame from accessing a cross-origin frame.', 'SecurityError');
      return Object.freeze({ href: entry.href, origin: entry.origin });
    },
    postMessage(data, options, transfer) {
      const { moved, targetOrigin } = postArgs(options, transfer);
      const [port] = moved;
      if (moved.length > 1 || (port && !(port instanceof MessagePortClass))) throw unmovable();
      if (!entry || !opener.linked || opaque) return;
      const reply = randomId();
      if (port) {
        ports.set(reply, port);
        // Firebase's handler gives the frame 50 ms to acknowledge, less than the trip there takes.
        port.postMessage({ status: 'ack', eventId: data?.eventId, eventType: data?.eventType, response: null });
      }
      host({ type: ${literal(FRAME_MESSAGE)}, doc, origin: own, targetOrigin, frame: index, reply, data });
    },
  });
  // URLs carry no '<', so the list can't end the script Electrobun puts it in.
  const frames = Object.freeze(${JSON.stringify(entries)}.map((entry, index) => frameOf(entry && entry.origin === own ? entry : null, index)));
  Object.assign(opener, {
    answer: (reply, data) => {
      const port = ports.get(reply);
      ports.delete(reply);
      if (port && data !== undefined) port.postMessage(data);
    },
  });
  const stub = Object.freeze({
    get closed() { return opener.closed; },
    close() {},
    focus() {},
    blur() {},
    postMessage(data, options, transfer) {
      post({ type: ${literal(OPENER_MESSAGE)} }, data, options, transfer);
    },
    get length() { return frames.length; },
    get frames() { return frames; },
    get self() { return stub; },
    get window() { return stub; },
    get top() { return stub; },
    get parent() { return stub; },
  });
  Object.assign(opener, { linked: true, window: stub });
  // Setting window.opener, as to null, severs it, as in a browser.
  Object.defineProperty(window, 'opener', {
    configurable: true,
    enumerable: true,
    get: () => stub,
    set: (value) => {
      opener.linked = false;
      Object.defineProperty(window, 'opener', { configurable: true, enumerable: true, writable: true, value });
    },
  });
`;

const PANE_API = `
  Object.defineProperty(window, '__visorPopups', {
    value: Object.freeze({
      confirm: (id, token, origin) => { if (id === doc && origin === own && !opaque) host({ type: ${literal(CONFIRM)}, token }); },
      fromPopup: (id, data, origin, target) => { const entry = handles.get(id); if (entry && reaches(target)) deliver(entry.handle, data, origin); },
      closed: (id) => { const entry = handles.get(id); if (entry) entry.state.closed = true; },
      fromOpener: (data, origin, target) => { if (opener.linked && reaches(target)) deliver(opener.window, data, origin); },
      openerClosed: () => { opener.closed = true; },
      frameReply: (reply, data, target) => opener.answer?.(reply, reaches(target) ? data : undefined),
    }),
  });
`;

/**
 * The preload for a view's pages, run before their own scripts. A popup's view, given its opener's
 * frames, also gives its pages a `window.opener`; it serves only popups with those frames, so no
 * other tab's pages see one.
 */
export const viewPreload = (frames?: readonly OpenerFrame[]) =>
  `(() => {${PAGE_BRIDGE}${frames ? openerScript(frames) : ''}${PANE_API}})();`;

const Id = z.string().check(z.regex(/^[0-9a-f]{32}$/));

const relayed = {
  doc: Id,
  origin: z.string(),
  targetOrigin: z.string(),
  data: z.unknown(),
};

/** What a view's page sends the pane. A page can send anything, so none of it is trusted as is. */
const PageMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal(CLOSE) }),
  z.object({
    type: z.literal(OPEN),
    id: Id,
    url: WebUrlSchema,
    frames: z.optional(
      z
        .array(z.nullable(z.string().check(z.maxLength(MAX_FRAME_URL))))
        .check(z.maxLength(MAX_FRAMES)),
    ),
  }),
  z.object({ type: z.literal(POPUP_CLOSE), id: Id }),
  z.object({ type: z.literal(POPUP_MESSAGE), id: Id, ...relayed }),
  z.object({ type: z.literal(OPENER_MESSAGE), ...relayed }),
  z.object({ type: z.literal(CONFIRM), token: Id }),
  z.object({
    type: z.literal(FRAME_MESSAGE),
    frame: z.int().check(z.minimum(0), z.maximum(MAX_FRAMES - 1)),
    reply: Id,
    ...relayed,
  }),
]);

export type PageMessage = z.infer<typeof PageMessageSchema>;

export type FrameMessage = Extract<PageMessage, { type: typeof FRAME_MESSAGE }>;

export type RelayedMessage =
  | Extract<PageMessage, { type: typeof POPUP_MESSAGE }>
  | Extract<PageMessage, { type: typeof OPENER_MESSAGE }>
  | FrameMessage;

const isOrigin = (value: string) => {
  try {
    return new URL(value).origin === value;
  } catch {
    return false;
  }
};

const encoder = new TextEncoder();

// oxlint-disable-next-line visor/comments -- the backend measures request bodies in bytes
// Limits count UTF-8 bytes, as the backend reads a request.
const fitsRelay = (data: unknown, limit: number) =>
  encoder.encode(JSON.stringify(data) ?? '').byteLength <= limit;

/**
 * The opener's frames its page reported, keeping only those at the popup's first address's origin:
 * the sign-in pages that use them stay there, and no page elsewhere learns where the rest are.
 * Fragments go, as a frame's can change on every load, like Firebase's, and the list is part of the
 * popup view's preload.
 */
export const openerFrames = (popupUrl: string, urls: readonly (string | null)[] = []) => {
  const { origin } = new URL(popupUrl);

  return urls.map((url): OpenerFrame => {
    const address = url === null ? undefined : URL.parse(url);

    if (address?.origin !== origin || !/^https?:$/.test(address.protocol)) return null;

    address.hash = '';

    return { href: address.href, origin };
  });
};

/** A page's message, whether Electrobun passed it parsed or as JSON text. */
export const pageMessage = (detail: unknown): PageMessage | undefined => {
  let value = detail;

  if (typeof detail === 'string') {
    try {
      value = JSON.parse(detail);
    } catch {
      return undefined;
    }
  }

  const parsed = PageMessageSchema.safeParse(value);

  if (!parsed.success) return undefined;

  const message = parsed.data;

  if (
    message.type !== POPUP_MESSAGE &&
    message.type !== OPENER_MESSAGE &&
    message.type !== FRAME_MESSAGE
  ) {
    return message;
  }

  const target = message.targetOrigin === '*' || isOrigin(message.targetOrigin);
  const limit = message.type === FRAME_MESSAGE ? MAX_FRAME_MESSAGE : MAX_MESSAGE;

  return isOrigin(message.origin) && target && fitsRelay(message.data, limit) ? message : undefined;
};

/**
 * Asks the page now in a view to confirm it's the document that sent a message, from the origin it
 * reported. Another document there, as when a page claims another origin and then navigates to it,
 * can't, and the preload checks the origin it read before the page's scripts ran.
 */
export const confirmScript = (message: RelayedMessage, token: string) =>
  `window.__visorPopups?.confirm(${literal(message.doc)}, ${literal(token)}, ${literal(message.origin)})`;

const json = (data: unknown) => JSON.stringify(data) ?? 'undefined';

// Each delivery names its target origin, which the preload holds to the page's real origin.
export const fromPopupScript = (handle: string, message: RelayedMessage) =>
  `window.__visorPopups?.fromPopup(${literal(handle)}, ${json(message.data)}, ${literal(message.origin)}, ${literal(message.targetOrigin)})`;

export const fromOpenerScript = (message: RelayedMessage) =>
  `window.__visorPopups?.fromOpener(${json(message.data)}, ${literal(message.origin)}, ${literal(message.targetOrigin)})`;

export const popupClosedScript = (handle: string) =>
  `window.__visorPopups?.closed(${literal(handle)})`;

export const OPENER_CLOSED_SCRIPT = 'window.__visorPopups?.openerClosed()';

export const frameReplyScript = (message: FrameMessage, reply: unknown) =>
  `window.__visorPopups?.frameReply(${literal(message.reply)}, ${json(reply)}, ${literal(message.origin)})`;
