import { isSafeNext, resumeAppPage } from '@visor/shared/link/link';
import * as z from 'zod/mini';
import { createStore, useStore } from 'zustand';

import { rememberInstance } from './recovery';

const SWITCH = 'visor:switch-instance';
const INSETS = 'visor:frame-insets';
const ASK_INSETS = 'visor:ask-frame-insets';
const PAGE = 'visor:frame-page';
const ACTIVE = 'visor:frame-active';
const NAVIGATE = 'visor:frame-navigate';

const MAX_WARM_FRAMES = 6;
const ANSWER_MS = 12_000;

export type FramedInstance = {
  url: string;
  src: string;
  page: string;
  opened: number;
  state: 'loading' | 'ready' | 'offline';
  navigates: boolean;
  cover: boolean;
  pendingNavigation?: { page: string; seq: number };
};

type FrameStoreState = {
  active: string | null;
  previous: string | null;
  // oxlint-disable-next-line visor/comments -- browsers reload an iframe whose sibling DOM order changes
  mounted: string[];
  recent: string[];
  frames: Record<string, FramedInstance>;
  opened: number;
};

const EMPTY_STATE: FrameStoreState = {
  active: null,
  previous: null,
  mounted: [],
  recent: [],
  frames: {},
  opened: 0,
};

const frame = createStore<FrameStoreState>()(() => EMPTY_STATE);

// Only the browser ever frames an instance, so a render off it, as in tests, shows what's there now
// rather than the store's first state.
const current = { ...frame, getInitialState: frame.getState };

export const useFramedInstance = (): FramedInstance | null =>
  useStore(current, (state) => (state.active ? (state.frames[state.active] ?? null) : null));

export const useFramedState = () => useStore(current);

const dropUnready = (
  frames: Record<string, FramedInstance>,
  mounted: string[],
  recent: string[],
  keep?: string,
) => {
  const kept: Record<string, FramedInstance> = {};

  for (const [key, entry] of Object.entries(frames)) {
    if (key === keep || entry.state === 'ready') kept[key] = entry;
  }

  return {
    frames: kept,
    mounted: mounted.filter((key) => key in kept),
    recent: recent.filter((key) => key in kept),
  };
};

const trimWarm = (
  frames: Record<string, FramedInstance>,
  mounted: string[],
  recent: string[],
  keep: readonly (string | null)[],
) => {
  const protectedKeys = new Set(keep.filter((key): key is string => key !== null));
  const trimmed = { ...frames };
  let nextRecent = [...recent];

  while (Object.keys(trimmed).length > MAX_WARM_FRAMES) {
    const oldest = nextRecent.find((key) => !protectedKeys.has(key));

    if (!oldest) break;

    delete trimmed[oldest];
    nextRecent = nextRecent.filter((key) => key !== oldest);
  }

  return {
    frames: trimmed,
    mounted: mounted.filter((key) => key in trimmed),
    recent: nextRecent,
  };
};

const touchRecent = (recent: string[], url: string) => [
  ...recent.filter((key) => key !== url),
  url,
];

const warmFrameCovers = (entry: FramedInstance | null) =>
  entry !== null && (entry.state !== 'loading' || entry.cover);

export const displayedFrameUrl = ({ active, previous, frames }: FrameStoreState) => {
  const current = active ? (frames[active] ?? null) : null;

  if (warmFrameCovers(current)) return active;

  return previous && frames[previous]?.state === 'ready' ? previous : null;
};

export const useFrameCoversHost = () =>
  useStore(current, (state) => displayedFrameUrl(state) !== null);

const openEntry = (url: string, src: string, { cover }: { cover: boolean }) => {
  frame.setState((state) => {
    const opened = state.opened + 1;
    const cleaned = dropUnready(state.frames, state.mounted, state.recent, url);
    const shownBefore = displayedFrameUrl(state);

    const previous =
      !cover && shownBefore && shownBefore !== url && cleaned.frames[shownBefore]?.state === 'ready'
        ? shownBefore
        : null;

    const entry: FramedInstance = {
      url,
      src,
      page: resumeAppPage(src),
      opened,
      state: 'loading',
      navigates: false,
      cover,
    };

    const mounted = cleaned.mounted.includes(url) ? cleaned.mounted : [...cleaned.mounted, url];
    const recent = touchRecent(cleaned.recent, url);

    const trimmed = trimWarm({ ...cleaned.frames, [url]: entry }, mounted, recent, [url, previous]);

    return {
      ...trimmed,
      active: url,
      previous,
      opened,
    };
  });
};

export const hasWarmFrame = (url: string) => frame.getState().frames[url]?.state === 'ready';

const scheduleTimeout = (url: string, opening: number) => {
  setTimeout(() => {
    const entry = frame.getState().frames[url];

    if (entry?.opened === opening && entry.state === 'loading') {
      frameUnavailable(url, opening);
    }
  }, ANSWER_MS);
};

export const showInstance = (url: string | null, page = '/') => {
  if (!url) {
    frame.setState((state) => {
      const cleaned = dropUnready(state.frames, state.mounted, state.recent);

      return { ...state, ...cleaned, active: null, previous: null };
    });
    rememberInstance(null);

    return;
  }

  openEntry(url, page, { cover: true });
  rememberInstance(url, page);
};

export const dropInstance = (url: string) => {
  frame.setState((state) => {
    if (!(url in state.frames)) return state;

    const frames = { ...state.frames };

    delete frames[url];

    return {
      ...state,
      active: state.active === url ? null : state.active,
      previous: state.previous === url ? null : state.previous,
      mounted: state.mounted.filter((key) => key !== url),
      recent: state.recent.filter((key) => key !== url),
      frames,
    };
  });
};

const frameState = (
  url: string,
  state: 'ready' | 'offline',
  opening?: number,
  navigates?: boolean,
) => {
  const currentState = frame.getState();
  const entry = currentState.frames[url];

  if (!entry || (opening !== undefined && entry.opened !== opening)) return;

  const nextNavigates = navigates ?? entry.navigates;

  if (entry.state === state && entry.navigates === nextNavigates) return;

  frame.setState({
    previous: currentState.active === url ? null : currentState.previous,
    frames: {
      ...currentState.frames,
      [url]: { ...entry, state, navigates: nextNavigates },
    },
  });
};

export const heardFrom = (url: string, navigates?: boolean) =>
  frameState(url, 'ready', undefined, navigates);

export const noteFramePage = (url: string, page: string) => {
  const currentState = frame.getState();
  const entry = currentState.frames[url];

  if (!entry || entry.page === page) return;

  frame.setState({
    frames: {
      ...currentState.frames,
      [url]: { ...entry, page },
    },
  });
};

export const frameUnavailable = (url: string, opening?: number) =>
  frameState(url, 'offline', opening);

export const resumeInstance = (url: string, page: string, { cover = true } = {}) => {
  openEntry(url, page, { cover });
  rememberInstance(url, page);
  scheduleTimeout(url, frame.getState().frames[url]?.opened ?? frame.getState().opened);
};

export const activateWarmInstance = (url: string, explicitPage?: string): void => {
  const existing = frame.getState().frames[url];

  if (existing?.state !== 'ready') return;

  const target = explicitPage && explicitPage !== '/' ? explicitPage : undefined;

  if (target && !existing.navigates) {
    resumeInstance(url, target, { cover: false });

    return;
  }

  frame.setState((state) => {
    const entry = state.frames[url];

    if (entry?.state !== 'ready') return state;

    const cleaned = dropUnready(state.frames, state.mounted, state.recent, url);
    const seq = state.opened + 1;

    const nextEntry: FramedInstance = {
      ...entry,
      cover: false,
      ...(target ? { page: target, pendingNavigation: { page: target, seq } } : {}),
    };

    return {
      ...cleaned,
      active: url,
      previous: null,
      opened: seq,
      recent: touchRecent(cleaned.recent, url),
      frames: { ...cleaned.frames, [url]: nextEntry },
    };
  });
  rememberInstance(url, target ?? existing.page);
};

export const installedApp = () =>
  window.matchMedia('(display-mode: standalone)').matches ||
  ('standalone' in navigator && navigator.standalone === true);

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

const AskInsetsSchema = z.object({
  type: z.literal(ASK_INSETS),
  navigates: z.optional(z.boolean()),
});

const InsetsMessageSchema = z.object({ type: z.literal(INSETS), insets: InsetsSchema });
const SwitchSchema = z.object({ type: z.literal(SWITCH), url: z.string() });
const SwitchPageSchema = z.object({ next: z.string().check(z.refine(isSafeNext)) });
const PageSchema = z.object({ type: z.literal(PAGE), page: z.string() });
const ActiveMessageSchema = z.object({ type: z.literal(ACTIVE), active: z.boolean() });

const NavigateMessageSchema = z.object({
  type: z.literal(NAVIGATE),
  page: z.string().check(z.refine(isSafeNext)),
});

export const measureInsets = (element: Element): Insets => {
  const style = getComputedStyle(element);

  return {
    top: Number.parseFloat(style.paddingTop),
    right: Number.parseFloat(style.paddingRight),
    bottom: Number.parseFloat(style.paddingBottom),
    left: Number.parseFloat(style.paddingLeft),
  };
};

export const insetsMessage = (insets: Insets) => ({ type: INSETS, insets });

export const askFrameForInsets = () =>
  window.parent.postMessage({ type: ASK_INSETS, navigates: true }, '*');

export const insetsRequest = (data: unknown) => z.validate(AskInsetsSchema, data);

export const insetsRequestNavigates = (data: unknown) => {
  const message = AskInsetsSchema.safeParse(data);

  return message.success ? message.data.navigates === true : false;
};

export const framedInsets = (data: unknown): Insets | undefined => {
  const message = InsetsMessageSchema.safeParse(data);

  return message.success ? message.data.insets : undefined;
};

export const switchRequest = (data: unknown) => {
  const message = SwitchSchema.safeParse(data);

  return message.success ? message.data.url : undefined;
};

export const switchPage = (data: unknown) => {
  const message = SwitchPageSchema.safeParse(data);

  return message.success ? message.data.next : '/';
};

export const tellFramePage = (page: string) => window.parent.postMessage({ type: PAGE, page }, '*');

export const framedPage = (data: unknown) => {
  const message = PageSchema.safeParse(data);

  return message.success ? message.data.page : undefined;
};

export const activeMessage = (active: boolean) => ({ type: ACTIVE, active });

export const framedActive = (data: unknown): boolean | undefined => {
  const message = ActiveMessageSchema.safeParse(data);

  return message.success ? message.data.active : undefined;
};

export const navigateMessage = (page: string) => ({ type: NAVIGATE, page });

export const framedNavigate = (data: unknown): string | undefined => {
  const message = NavigateMessageSchema.safeParse(data);

  return message.success ? message.data.page : undefined;
};

const childActive = createStore<{ active: boolean }>()(() => ({ active: true }));

const currentChildActive = { ...childActive, getInitialState: childActive.getState };

export const setChildFrameActive = (active: boolean) => childActive.setState({ active });

export const useChildFrameActive = () => useStore(currentChildActive, (state) => state.active);
