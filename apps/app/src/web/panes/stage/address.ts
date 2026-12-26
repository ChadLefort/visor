import { addressOf, inWorkspace, paneWindow, tiled } from '../window/pane-window';
import type { PageRouter, SplitState } from '../window/pane-window';
import { entriesOf, indexOf, pageHref } from './pane-router';

type Stand = { pane: string; at: number };

type Entry = Stand & { from?: Stand };

type Bridge = {
  focus: (pane: string) => void;
  open: (pane: string, href: string) => void;
};

// oxlint-disable-next-line visor/comments -- history.push and replace would be async with blockers
const NOW = { ignoreBlocker: true };

const entries = new Map<string, Entry>();
let applying = false;
let bridge: Bridge | undefined;
let stop: (() => void) | undefined;

const state = () => paneWindow.getState();

export const isApplying = () => applying;

const keyOf = (router: PageRouter) => router.history.location.state.__TSR_key ?? '';

const leaving = (app: PageRouter) => !inWorkspace(app, app.history.location.href);

export const dockOf = (search: string): SplitState['dock'] => {
  const dock = new URLSearchParams(search).get('terminal');

  return dock === 'open' || dock === 'full' ? dock : undefined;
};

// oxlint-disable-next-line visor/comments -- answers whether it was awake, as while it loads or shows a page of its own
export const restRouter = (app: PageRouter) =>
  // oxlint-disable-next-line typescript/no-misused-promises -- TanStack's own subscription, by reference
  app.history.subscribers.delete(app.load);

export const wakeRouter = (app: PageRouter) => {
  // oxlint-disable-next-line typescript/no-misused-promises -- TanStack's own subscription, by reference
  app.history.subscribers.add(app.load);
};

// oxlint-disable-next-line visor/comments -- the window's entry has the page pane's address and says where that pane stood
const write = (app: PageRouter, how: 'push' | 'replace', from: Stand | undefined) => {
  const { split } = state();

  if (!split?.page) return;

  const address = addressOf(split);

  if (how === 'push' || address !== app.history.location.href) {
    const before = applying;

    applying = true;
    app.history[how](address, undefined, NOW);
    applying = before;
  }

  entries.set(keyOf(app), { pane: split.page, at: indexOf(split.router), from });
};

const showPage = (app: PageRouter) => {
  if (!leaving(app)) write(app, 'replace', entries.get(keyOf(app))?.from);
};

export const paneMoved = (pane: string, router: PageRouter, action: string) => {
  const { split, away, appRouter: app } = state();

  if (!stop || !app || away || applying || split?.page !== pane) return;

  const current = entries.get(keyOf(app));

  if (action === 'REPLACE') showPage(app);
  else if (
    action !== 'PUSH' &&
    current?.from?.pane === pane &&
    current.from.at === indexOf(router)
  ) {
    app.history.back();
  } else write(app, 'push', current);
};

const showIn = (router: PageRouter, href: string, recorded: number | undefined) => {
  const now = indexOf(router);
  const at = [recorded, now].find((index = -1) => entriesOf(router)[index] === href);

  if (at === undefined) router.history.push(href, undefined, NOW);
  else if (at !== now) router.history.go(at - now, NOW);
};

const applyAddress = (app: PageRouter, first?: string) => {
  const { href, search } = app.history.location;

  if (leaving(app)) {
    // oxlint-disable-next-line visor/comments -- a subscriber added while they are told is told too, so this loads the page
    wakeRouter(app);

    return;
  }

  applying = true;

  try {
    const entry = entries.get(keyOf(app));
    const { split } = state();
    const pane = entry ? entry.pane : first;

    paneWindow.setState({ split: split && { ...split, dock: dockOf(search) } });

    if (pane && split?.contents[pane]?.kind === 'page') bridge?.focus(pane);

    const now = state().split;

    if (now?.page) showIn(now.router, pageHref(href), entry?.at);
    else if (now) bridge?.open(now.layout.focused, pageHref(href));

    write(app, 'replace', entry?.from);
  } finally {
    applying = false;
  }
};

// oxlint-disable-next-line visor/comments -- back from a page of the window's own, or from one it never got to
const resume = () => {
  const { split, appRouter: app } = state();

  if (!split || !app || leaving(app) || !restRouter(app)) return;

  paneWindow.setState({ away: false });

  if (app.history.location.href === addressOf(split)) showPage(app);
  else applyAddress(app);
};

// oxlint-disable-next-line visor/comments -- first: the pane whose page the window's entries from before the split were
export const startBridge = (app: PageRouter, hooks: Bridge, first: string | undefined) => {
  bridge = hooks;
  showPage(app);

  const offHistory = app.history.subscribe(() => {
    if (!applying && !state().away) applyAddress(app, first);
  });

  const offLanded = app.subscribe('onResolved', ({ toLocation }) => {
    if (!inWorkspace(app, toLocation.href)) paneWindow.setState({ away: true });
    else if (tiled(state().split)) resume();
  });

  const offWindow = paneWindow.subscribe(({ split, away }, previous) => {
    if (applying || away || !split || !previous.split) return;

    if (split.page !== previous.split.page || split.dock !== previous.split.dock) showPage(app);
  });

  stop = () => {
    offHistory();
    offLanded();
    offWindow();
    entries.clear();
    stop = undefined;
  };
};

export const stopBridge = () => stop?.();
