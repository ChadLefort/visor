import { isSafeNext } from '@visor/shared/link';
import * as z from 'zod/mini';
import { createStore, useStore } from 'zustand';

import { rememberInstance } from './recovery';

const SWITCH = 'visor:switch-instance';
const INSETS = 'visor:frame-insets';
const ASK_INSETS = 'visor:ask-frame-insets';
const PAGE = 'visor:frame-page';

type Shown = { url: string; page: string; opened: number; state: 'loading' | 'ready' | 'offline' };

// One value, counted per open, so opening a page of the instance already shown, even the same one
// after the owner moved around inside it, loads it again.
const frame = createStore<{ shown: Shown | null; opened: number }>()(() => ({
  shown: null,
  opened: 0,
}));

// Only the browser ever frames an instance, so a render off it, as in tests, shows what's there now
// rather than the store's first state.
const current = { ...frame, getInitialState: frame.getState };

/**
 * The instance this app shows inside itself and the page it opened there, like a chat a
 * notification points at, or null while the app shows its own.
 */
export const useFramedInstance = () => useStore(current, (state) => state.shown);

const show = (url: string | null, page: string) =>
  frame.setState(({ opened }) => ({
    opened: opened + 1,
    shown: url ? { url, page, opened: opened + 1, state: 'loading' } : null,
  }));

export const showInstance = (url: string | null, page = '/') => {
  show(url, page);
  rememberInstance(url, page);
};

/** A slow or unreachable frame must leave recovery controls available. */
const ANSWER_MS = 12_000;

const frameState = (url: string, state: 'ready' | 'offline', opening?: number) => {
  const { shown } = frame.getState();

  if (
    !shown ||
    shown.url !== url ||
    (opening !== undefined && shown.opened !== opening) ||
    shown.state === state
  )
    return;

  frame.setState({ shown: { ...shown, state } });
};

/** The framed instance has loaded far enough to talk. */
export const heardFrom = (url: string) => frameState(url, 'ready');

export const frameUnavailable = (url: string, opening?: number) =>
  frameState(url, 'offline', opening);

/** Keeps the destination available for Retry rather than silently abandoning an offline frame. */
export const resumeInstance = (url: string, page: string) => {
  showInstance(url, page);

  const { opened: opening } = frame.getState();

  setTimeout(() => {
    if (frame.getState().shown?.state === 'loading') frameUnavailable(url, opening);
  }, ANSWER_MS);
};

// iOS starts an installed app over at its home page whenever it's been closed, and opens any other
// site from it in a Safari sheet.
export const installedApp = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  ('standalone' in navigator && navigator.standalone === true);

// The last two labels of a name, and an address whole: what two hosts of one site share.
const siteOf = (hostname: string) =>
  /^[\d.]+$|:/.test(hostname) ? hostname : hostname.split('.').slice(-2).join('.');

/**
 * Whether an instance is on this page's site, like two subdomains of one domain, which is the only
 * place an instance lets another frame it. Two `.local` names are two sites. The browser decides
 * with its list of public suffixes, which this has none of, so two sites under a suffix like
 * `co.uk` read as one here: that frame is refused and the recovery controls show.
 */
export const framable = (url: string) => {
  const here = new URL(window.location.origin);
  const there = new URL(url);

  return here.protocol === there.protocol && siteOf(here.hostname) === siteOf(there.hostname);
};

/**
 * Whether this page shows another instance in its frame rather than leaving for it, as a switch
 * does in the installed app and in a browser tab alike: one on this site, unless this page is open
 * `elsewhere`, at an address the group doesn't know this instance by. Without that answer only the
 * installed app tries the frame, since leaving it opens a Safari sheet; a tab just goes there.
 */
export const framesInstance = (url: string, elsewhere?: boolean) =>
  framable(url) && (elsewhere === undefined ? installedApp() : !elsewhere);

/** Shown inside another instance's app, which then does the switching. */
export const inInstanceFrame = () => typeof window !== 'undefined' && window.parent !== window;

// Only instances listed in Settings may frame a page, by its CSP, and the app checks the sender.
export const askFrameToSwitch = (url: string, next = '/') =>
  window.parent.postMessage({ type: SWITCH, url, next }, '*');

const InsetsSchema = z.object({
  top: z.number(),
  right: z.number(),
  bottom: z.number(),
  left: z.number(),
});

export type Insets = z.infer<typeof InsetsSchema>;

const AskInsetsSchema = z.object({ type: z.literal(ASK_INSETS) });
const InsetsMessageSchema = z.object({ type: z.literal(INSETS), insets: InsetsSchema });
const SwitchSchema = z.object({ type: z.literal(SWITCH), url: z.string() });
const SwitchPageSchema = z.object({ next: z.string().check(z.refine(isSafeNext)) });
const PageSchema = z.object({ type: z.literal(PAGE), page: z.string() });

/** This app's insets, in pixels, from an element padded by them. */
export const measureInsets = (element: Element): Insets => {
  const style = getComputedStyle(element);

  return {
    top: parseFloat(style.paddingTop),
    right: parseFloat(style.paddingRight),
    bottom: parseFloat(style.paddingBottom),
    left: parseFloat(style.paddingLeft),
  };
};

export const insetsMessage = (insets: Insets) => ({ type: INSETS, insets });

/** Asked by the framed instance once it's listening, since it may miss the first ones sent. */
export const askFrameForInsets = () => window.parent.postMessage({ type: ASK_INSETS }, '*');

export const insetsRequest = (data: unknown) => z.validate(AskInsetsSchema, data);

export const framedInsets = (data: unknown): Insets | undefined => {
  const message = InsetsMessageSchema.safeParse(data);

  return message.success ? message.data.insets : undefined;
};

export const switchRequest = (data: unknown) => {
  const message = SwitchSchema.safeParse(data);

  return message.success ? message.data.url : undefined;
};

/** The page a switch request asks to land on there, home unless it names one of the app's own. */
export const switchPage = (data: unknown) => {
  const message = SwitchPageSchema.safeParse(data);

  return message.success ? message.data.next : '/';
};

/** Tells the app framing this page where it is now, so reopening the app comes back here. */
export const tellFramePage = (page: string) => window.parent.postMessage({ type: PAGE, page }, '*');

export const framedPage = (data: unknown) => {
  const message = PageSchema.safeParse(data);

  return message.success ? message.data.page : undefined;
};
