import { workspace } from '@visor/editor/workspace/store';
import type { PaneDrop } from '@visor/shared/panes/pane-drop';
import {
  DIVIDER_STEP,
  dividerMiddle,
  dividerPosition,
  dividerShare,
  neighbor,
  paneFrames,
} from '@visor/shared/panes/pane-frames';
import type { PaneDivider, PaneFrame } from '@visor/shared/panes/pane-frames';
import {
  closePane,
  evenPanes,
  fitPane,
  focusPane,
  moveToEdge,
  paneLayout,
  resizePanes,
  soundLayout,
  splitEdge,
  splitPane,
  swapPanes,
  toggleMaximized,
} from '@visor/shared/panes/pane-layout';
import type { PaneLayout } from '@visor/shared/panes/pane-layout';
import { axisOf, leaves, opposite } from '@visor/shared/panes/pane-tree';
import type { PaneSide } from '@visor/shared/panes/pane-tree';
import { PANE_LIMITS } from '@visor/shared/panes/window-panes';
import { rexEntry, rexNeighbor } from '@visor/shared/rex/rex-layout';
import type { PaneShellPlace } from '@visor/shared/terminal/terminals';
import { toast } from '@visor/ui/toasts/toast';
import { announce } from 'react-aria/private/live-announcer/LiveAnnouncer';

import { carryOutsideCode } from '~/web/code/hooks';

import { rexWindowIn } from '../rex/rex-window-in';
import type { SavedPanes } from '../saved/saved-panes';
import {
  contentsOf,
  movedInto,
  panesOf,
  relaid,
  tabOf,
  withoutTabs,
  withTab,
} from '../tabs/tab-state';
import { endShell, openShells, startShell } from '../terminal/pane-shells';
import { addressOf, inWorkspace, paneWindow, tiled } from '../window/pane-window';
import type {
  ClosedPane,
  ClosedTab,
  PageRouter,
  PaneContent,
  PaneTab,
  SplitState,
} from '../window/pane-window';
import {
  dockOf,
  isApplying,
  paneMoved,
  restRouter,
  startBridge,
  stopBridge,
  wakeRouter,
} from './address';
import { glide } from './pane-motion';
import { makeRouter, passOn } from './pane-router';
import type { Step } from './pane-router';
import { holdPlaces } from './places';
import {
  beside,
  commit,
  holderOf,
  measureRoom,
  movedLayout,
  newId,
  paneElement,
  sameTree,
  settled,
  shellHolder,
  soleOf,
} from './split-state';

type Place = (layout: PaneLayout, room: PaneFrame) => PaneLayout | undefined;

type Content = (before: PaneLayout) => PaneContent;

// oxlint-disable-next-line visor/comments -- undefined when there is no room, which it has said by then
type Change = (split: SplitState) => Partial<SplitState> | undefined;

type Filling = { href: string } | Extract<PaneContent, { kind: 'terminal' | 'rex' }>;

const GONE = 'That terminal has closed.';
export const ELSEWHERE = 'That page is open in another pane.';
const SHELL_ELSEWHERE = 'That terminal is open in another pane.';

const state = () => paneWindow.getState();

const lastFocus = new Map<string, HTMLElement>();

const KEYS_TO =
  '[data-autofocus], [data-terminal-host], main, [data-composer] [contenteditable="true"]';

// oxlint-disable-next-line visor/comments -- browsers refuse focus on what isn't drawn yet, or was drawn and is gone
export const reveal = (id: string) =>
  requestAnimationFrame(() => {
    // oxlint-disable-next-line visor/comments -- a double-click shows a tab first, then names it, within one frame
    if (state().renaming) return;

    const pane = paneElement(id);
    const part = pane?.querySelector<HTMLElement>('[data-rex-block][data-focused]') ?? pane;
    const last = lastFocus.get(id);

    if (!part) return;

    for (const target of [
      ...(last && part.contains(last) ? [last] : []),
      ...part.querySelectorAll<HTMLElement>(KEYS_TO),
      part,
    ]) {
      if (part.contains(document.activeElement)) return;

      target.focus({ preventScroll: true });
    }
  });

export const focus = (id: string, { dom = false }: { dom?: boolean } = {}) => {
  const { split } = state();
  const tab = split && tabOf(split, id);

  if (!tab) return;

  if (split.tab !== tab.id || tab.layout.focused !== id) {
    commit({
      tab: tab.id,
      layout: focusPane(tab.layout, id),
      picking: split.picking === id ? id : undefined,
    });
  }

  if (dom) reveal(id);
};

export const focusSplit = (id: string, block: string, how?: { dom: boolean }) => {
  const { split } = state();
  const content = split?.contents[id];

  if (!split || content?.kind !== 'rex') return;

  if (content.recent[0] !== block) {
    const recent = [block, ...content.recent.filter((other) => other !== block)];

    commit({ contents: { ...split.contents, [id]: { ...content, recent } } });
  }

  focus(id, how);
};

export const enter = (target: Element) => {
  // oxlint-disable-next-line visor/comments -- the code editor marks its own parts with data-pane too
  const pane = target.closest<HTMLElement>('.panes > [data-pane]');
  const id = pane?.dataset.pane;

  if (!id) return;

  // oxlint-disable-next-line visor/comments -- a press lands on text too, which can't take focus back
  const holds = target instanceof HTMLElement && target === document.activeElement;

  if (holds && target !== pane && !target.closest('.pane-picker')) lastFocus.set(id, target);

  focus(id);
};

const paneOfRouter = (router: PageRouter) =>
  state().split?.order.find((id) => {
    const content = state().split?.contents[id];

    return content?.kind === 'page' && content.router === router;
  });

const isTerminal = (content: PaneContent | undefined) =>
  content?.kind === 'terminal' || content?.kind === 'rex';

const land = (id: string, href: string) => {
  const kept = state().split;

  if (isTerminal(kept?.contents[id]) && kept?.picking !== id) void openBeside(href);
  else void fill(id, { href });
};

// oxlint-disable-next-line visor/comments -- the sidebar and palette navigate the page pane's router
const fillWaiting = (router: PageRouter, path: string) => {
  const { split } = state();

  if (split?.router !== router || isApplying()) return false;

  const { page, picking } = split;
  const { focused } = split.layout;
  const changing = picking === focused;

  // oxlint-disable-next-line visor/comments -- focused but not the page pane, it is empty, still loading or a terminal
  const waiting = !page || (focused !== page && (changing || !isTerminal(split.contents[focused])));

  if (waiting) {
    land(focused, path);

    return true;
  }

  if (picking !== undefined && (changing || picking === page)) {
    commit({ picking: undefined });
    reveal(focused);
  }

  return false;
};

// oxlint-disable-next-line visor/comments -- a conversation and Code are open in one pane at a time
const showHolder = (app: PageRouter, path: string, besides?: string) => {
  const sole = soleOf(app, path);
  const holder = holderOf(sole, besides);

  if (!holder) return false;

  focus(holder, { dom: true });

  const content = state().split?.contents[holder];

  if (sole === '/code' && path !== sole && content?.kind === 'page') {
    content.router.history.replace(path);
  }

  return true;
};

const take = (router: PageRouter, path: string, how: Step, fromPage = false) => {
  const { split, away, appRouter } = state();

  if (!split || away || !appRouter) return false;

  if (how !== 'go' && !inWorkspace(appRouter, path)) {
    appRouter.history[how](path);

    return true;
  }

  if (how === 'replace') return false;

  return (
    (how === 'push' && !fromPage && fillWaiting(router, path)) ||
    showHolder(appRouter, path, paneOfRouter(router))
  );
};

export const pageRouter = (app: PageRouter, href: string) =>
  makeRouter(app, href, {
    take,
    moved: (router, action) => {
      const id = paneOfRouter(router);

      if (id) paneMoved(id, router, action);
    },
  });

const bridge = {
  focus: (id: string) => focus(id),
  open: land,
};

export const refuse = (layout: PaneLayout) =>
  toast.show(
    leaves(layout.root).length >= PANE_LIMITS.panes
      ? `${PANE_LIMITS.panes} panes is the most.`
      : 'No room for another pane here.',
  );

// oxlint-disable-next-line visor/comments -- the bridge runs until the window's router has the page, so a change made meanwhile goes along
const handBack = async () => {
  const { split: shown, appRouter } = state();

  if (!shown?.page || tiled(shown) || !appRouter) return;

  wakeRouter(appRouter);
  await appRouter.navigate({
    href: addressOf(shown),
    replace: true,
    resetScroll: false,
    viewTransition: false,
    ignoreBlocker: true,
  });

  const { split: last } = state();
  const page = last?.page;

  if (!page || tiled(last)) return;

  stopBridge();
  passOn(last.router, appRouter.history);
  carryOutsideCode(last.router.history, appRouter.history);
  paneWindow.setState({ split: undefined, home: page, away: false });
};

const idle = (router: PageRouter) =>
  new Promise<void>((resolve) => {
    if (router.state.status !== 'pending') {
      resolve();

      return;
    }

    const off = router.subscribe('onResolved', () => {
      off();
      resolve();
    });
  });

const begin = async (change: Change): Promise<boolean> => {
  const { appRouter, area, home } = state();

  if (!appRouter || !area) return false;

  await idle(appRouter);

  const { href, search } = appRouter.history.location;

  if (!inWorkspace(appRouter, href)) return false;

  const router = pageRouter(appRouter, href);
  const layout = paneLayout(home);
  const tab = { id: newId(), layout };

  const whole: SplitState = {
    tabs: [tab],
    tab: tab.id,
    layout,
    contents: { [home]: { kind: 'page', router, ready: true } },
    order: [home],
    room: measureRoom(area),
    frames: {},
    page: home,
    router,
    dock: dockOf(search),
  };

  const next = change(whole);

  if (!next) return false;

  await router.load();

  if (appRouter.history.location.href !== href) return begin(change);

  const { activeElement } = document;

  if (activeElement instanceof HTMLElement && area.contains(activeElement)) {
    lastFocus.set(home, activeElement);
  }

  restRouter(appRouter);
  carryOutsideCode(appRouter.history, router.history);
  glide(() =>
    holdPlaces(home, () => paneWindow.setState({ split: settled({ ...whole, ...next }) })),
  );
  startBridge(appRouter, bridge, home);

  return true;
};

const applyNow = async (change: Change) => {
  const { split } = state();

  if (!split) return begin(change);

  const next = change(split);

  if (!next) return false;

  glide(() => commit({ ...next, picking: undefined }));

  return true;
};

let applying: Promise<unknown> = Promise.resolve();

const inTurn = <T>(run: () => Promise<T>) => {
  const next = applying.then(run);

  applying = next.catch(() => {});

  return next;
};

const apply = (change: Change, said: string) =>
  inTurn(async () => {
    const changed = await applyNow(change);

    if (changed) announce(said, 'polite');

    return changed;
  });

const add = (id: string, place: Place, content: Content) =>
  apply((split) => {
    const layout = place(split.layout, split.room);

    if (!layout) {
      refuse(split.layout);

      return undefined;
    }

    return {
      layout,
      contents: { ...split.contents, [id]: content(split.layout) },
      order: [...split.order, id],
    };
  }, 'Pane opened');

export const addTab = (
  make: (split: SplitState) => { tab: PaneTab; contents: SplitState['contents']; at?: number },
) =>
  apply((split) => {
    if (split.tabs.length >= PANE_LIMITS.workspaces) {
      toast.show(`${PANE_LIMITS.workspaces} tabs is the most.`);

      return undefined;
    }

    const { tab, contents, at } = make(split);

    return withTab(split, tab, contents, at);
  }, 'Tab opened');

export const split = async (side: 'right' | 'down', from?: string) => {
  const id = newId();

  await add(
    id,
    (layout, room) => splitPane(layout, from ?? layout.focused, side, id, room),
    (before) => ({ kind: 'empty', before }),
  );
};

export const openPane = async () => {
  const id = newId();

  await add(
    id,
    (layout, room) => fitPane(layout, id, beside(layout.focused), room),
    (before) => ({ kind: 'empty', before }),
  );
};

const arrive = async (id: string, router: PageRouter) => {
  await router.load();

  const { split: shown } = state();
  const content = shown?.contents[id];

  if (!shown || content?.kind !== 'page' || content.router !== router) return;

  commit({ contents: { ...shown.contents, [id]: { ...content, ready: true } } });

  if (shown.layout.focused === id) reveal(id);

  void handBack();
};

const keep = (closed: ClosedPane | ClosedTab) => {
  const contents = 'tab' in closed ? Object.values(closed.contents) : [closed.content];

  if (contents.some(({ kind }) => kind !== 'empty')) {
    paneWindow.setState({ closed: [...state().closed, closed].slice(-10) });
  }
};

export const fill = async (id: string, what: Filling) => {
  const { split: shown, appRouter } = state();
  const content = shown?.contents[id];

  if (!shown || !content || !appRouter) return;

  if (!('href' in what)) {
    keep({ id: newId(), content });
    commit({
      contents: { ...shown.contents, [id]: what },
      picking: undefined,
    });
    focus(id, { dom: true });

    return;
  }

  if (holderOf(soleOf(appRouter, what.href), id)) {
    cancel(id);
    showHolder(appRouter, what.href);

    return;
  }

  commit({ picking: undefined });

  if (content.kind === 'page') {
    focus(id, { dom: true });
    content.router.history.push(what.href);

    return;
  }

  const router = pageRouter(appRouter, what.href);

  keep({ id: newId(), content });
  commit({ contents: { ...shown.contents, [id]: { kind: 'page', router, ready: false } } });
  await arrive(id, router);
};

const addPage = async (href: string, place: (id: string) => Place) => {
  const { appRouter } = state();

  if (!appRouter || showHolder(appRouter, href)) return;

  const id = newId();

  if (await add(id, place(id), () => ({ kind: 'empty' }))) await fill(id, { href });
};

export const openBeside = (href: string, side?: PaneSide) =>
  addPage(
    href,
    (id) => (layout, room) =>
      side
        ? splitPane(layout, layout.focused, side, id, room)
        : fitPane(layout, id, beside(layout.focused), room),
  );

const leave = (change: Partial<SplitState>, said: string) => {
  const before = state().split;

  if (!before) return;

  const { focused } = change.layout ?? before.layout;

  glide(() => holdPlaces(focused, () => commit(change)));
  announce(said, 'polite');

  if (change.layout) reveal(focused);

  void handBack();
};

const remove = (id: string, tab: string, layout: PaneLayout) => {
  const { split: shown } = state();

  if (!shown) return;

  const { [id]: _, ...contents } = shown.contents;

  lastFocus.delete(id);
  leave(
    {
      ...relaid(shown, tab, layout),
      contents,
      order: shown.order.filter((other) => other !== id),
      picking: shown.picking === id ? undefined : shown.picking,
    },
    'Pane closed',
  );
};

export const closeTabs = (ids: readonly string[], next?: string) => {
  const { split: shown } = state();
  const rest = shown && withoutTabs(shown, ids, next);

  if (!rest || rest.tabs.length === shown.tabs.length) return;

  // oxlint-disable-next-line visor/comments -- the last one kept is the first one reopened
  for (const [at, tab] of [...shown.tabs.entries()].reverse()) {
    if (!ids.includes(tab.id)) continue;

    for (const pane of panesOf(tab)) lastFocus.delete(pane);

    keep({ tab, at, contents: contentsOf(shown, tab) });
  }

  leave(rest, 'Tab closed');
};

export const close = (id = state().split?.layout.focused) => {
  const { split: shown } = state();

  if (!shown || id === undefined) return;

  const content = shown.contents[id];
  const tab = tabOf(shown, id);

  if (!content || !tab) return;

  const layout = closePane(tab.layout, id);

  if (layout) {
    keep({ id, content, place: { before: tab.layout, after: layout } });
    remove(id, tab.id, layout);
  } else if (shown.tabs.length > 1) {
    closeTabs([tab.id]);
  } else if (content.kind !== 'page') {
    void fill(id, { href: shown.router.history.location.href });
  }
};

const holderOfContent = (app: PageRouter, content: PaneContent) => {
  if (content.kind === 'terminal') return shellHolder(state().split, content.shell);

  return content.kind === 'page'
    ? holderOf(soleOf(app, content.router.history.location.href))
    : undefined;
};

const unlessShown = (app: PageRouter, content: PaneContent): PaneContent =>
  holderOfContent(app, content)
    ? { kind: 'empty', reason: content.kind === 'terminal' ? SHELL_ELSEWHERE : ELSEWHERE }
    : content;

export const revive = async (id: string, content: PaneContent) => {
  if (content.kind === 'page' && !content.ready) await arrive(id, content.router);

  if (content.kind !== 'terminal' || (await openShells())?.has(content.shell) !== false) return;

  const now = state().split;

  if (now?.contents[id] === content) {
    commit({ contents: { ...now.contents, [id]: { kind: 'empty', reason: GONE } } });
  }
};

const reopenPane = ({ id, content, place: spot }: ClosedPane) =>
  add(
    id,
    (layout, room) =>
      spot && sameTree(layout.root, spot.after.root)
        ? focusPane(spot.before, id)
        : fitPane(layout, id, beside(layout.focused), room),
    () => content,
  );

const reopenTab = (app: PageRouter, { tab, at, contents }: ClosedTab) =>
  addTab(() => ({
    tab,
    at,
    contents: Object.fromEntries(
      Object.entries(contents).map(([id, content]) => [id, unlessShown(app, content)]),
    ),
  }));

export const reopen = async () => {
  const { closed, appRouter } = state();
  const last = closed.at(-1);

  if (!last || !appRouter) return;

  // oxlint-disable-next-line visor/comments -- a second press can come before the first one's page has loaded
  paneWindow.setState({ closed: closed.slice(0, -1) });

  const contents = 'tab' in last ? last.contents : { [last.id]: last.content };
  const holders = Object.values(contents).map((content) => holderOfContent(appRouter, content));

  if (holders[0] && holders.every(Boolean)) {
    focus(holders[0], { dom: true });

    return;
  }

  if (!(await ('tab' in last ? reopenTab(appRouter, last) : reopenPane(last)))) {
    paneWindow.setState({ closed: [...state().closed, last] });

    return;
  }

  reveal('tab' in last ? last.tab.layout.focused : last.id);

  await Promise.all(Object.entries(contents).map(([id, content]) => revive(id, content)));
};

export const cancel = (id: string) => {
  const { split: shown } = state();

  if (!shown) return;

  if (shown.picking === id) {
    commit({ picking: undefined });
    reveal(id);

    return;
  }

  const content = shown.contents[id];
  const tab = tabOf(shown, id);

  if (content?.kind !== 'empty' || !tab) return;

  const rest = closePane(tab.layout, id);

  if (content.before && rest && sameTree(rest.root, content.before.root)) {
    remove(id, tab.id, content.before);
  } else if (!rest && shown.tabs.length > 1) {
    closeTabs([tab.id], content.from);
  } else {
    close(id);
  }
};

// oxlint-disable-next-line visor/comments -- a pick that leaves the pane waiting named a page already open
export const picked = (id: string) => {
  const { split: shown } = state();

  if (!shown || (shown.picking !== id && shown.contents[id]?.kind !== 'empty')) return;

  const { focused } = shown.layout;

  cancel(id);

  const next = focused === id ? state().split?.page : focused;

  if (next) focus(next, { dom: true });
};

// oxlint-disable-next-line visor/comments -- its shell exited, so there is nothing to reopen
export const ended = (id: string) => {
  const { split: shown } = state();

  if (shown?.contents[id]?.kind !== 'terminal') return;

  commit({ contents: { ...shown.contents, [id]: { kind: 'empty' } } });
  close(id);
};

const shellPlace = (app: PageRouter, page: PageRouter): PaneShellPlace => {
  const sole = soleOf(app, page.history.location.href);

  if (sole === undefined) return { kind: 'home' };

  if (sole !== '/code') return { kind: 'conversation', key: sole };

  const named = new URLSearchParams(page.history.location.search).get('folder');
  const folder = named ?? workspace.getState().folder;

  return folder ? { kind: 'folder', path: folder } : { kind: 'home' };
};

const starting = new Set<string>();

export const openTerminal = async (id: string) => {
  const { split: shown, appRouter } = state();

  if (!shown || !appRouter || starting.has(id)) return;

  starting.add(id);

  try {
    const shell = await startShell(shellPlace(appRouter, shown.router));
    const now = state().split;

    if (now && (now.picking === id || now.contents[id]?.kind === 'empty')) {
      await fill(id, { kind: 'terminal', shell: shell.id, folder: shell.folder });
    } else {
      await endShell(shell.id);
    }
  } catch (error) {
    toast.error("Couldn't open a terminal", { error });
  } finally {
    starting.delete(id);
  }
};

export const step = (by: 1 | -1) => {
  const { split: shown } = state();

  if (!shown) return;

  const order = leaves(shown.layout.root);
  const next = order[(order.indexOf(shown.layout.focused) + by + order.length) % order.length];

  if (next) focus(next, { dom: true });
};

const across = (side: PaneSide) => {
  const { split: shown } = state();

  if (!shown) return undefined;

  const { focused, focusOrder } = shown.layout;

  return { shown, focused, next: neighbor(shown.frames, focused, side, focusOrder) };
};

export const focusSide = (side: PaneSide) => {
  const at = across(side);

  if (!at) return;

  const { shown, focused, next } = at;
  const here = rexWindowIn(shown.contents[focused]);
  const beside = here && rexNeighbor(here.window, side, here.recent);

  if (beside) {
    focusSplit(focused, beside, { dom: true });

    return;
  }

  if (!next) return;

  const there = rexWindowIn(shown.contents[next]);
  const entry = there && rexEntry(there.window, opposite(side), there.recent);

  if (entry) focusSplit(next, entry, { dom: true });
  else focus(next, { dom: true });
};

const moved = (id: string, change: Partial<SplitState>) => {
  glide(() => commit(change));
  announce('Pane moved', 'polite');
  reveal(id);
};

export const moveInto = (pane: string, to: PaneTab) => {
  const { split: shown } = state();

  if (!shown) return;

  const stays = tabOf(shown, pane)?.id === to.id;

  moved(pane, stays ? { layout: to.layout } : movedInto(shown, pane, to));
};

export const moveSide = (side: PaneSide) => {
  const at = across(side);

  if (!at) return;

  const { shown, focused, next } = at;

  const layout = next
    ? swapPanes(shown.layout, focused, next)
    : moveToEdge(shown.layout, focused, side, shown.room);

  if (layout) moved(focused, { layout });
};

const edgeOf = (dividers: PaneDivider[], frame: PaneFrame, side: PaneSide) => {
  const across = axisOf(side) === 'row';

  return dividers.find(({ axis, frame: line }) => {
    if (axis !== axisOf(side)) return false;

    const overlaps = across
      ? line.y < frame.y + frame.height && line.y + line.height > frame.y
      : line.x < frame.x + frame.width && line.x + line.width > frame.x;

    const gaps = {
      left: line.x + line.width - frame.x,
      right: line.x - frame.x - frame.width,
      up: line.y + line.height - frame.y,
      down: line.y - frame.y - frame.height,
    };

    return overlaps && Math.abs(gaps[side]) < 1;
  });
};

export const grow = (side: PaneSide) => {
  const { split: shown } = state();

  if (!shown || shown.layout.maximized) return;

  const { panes, dividers } = paneFrames(shown.layout.root, shown.room);
  const frame = panes[shown.layout.focused];

  const divider =
    frame && (edgeOf(dividers, frame, side) ?? edgeOf(dividers, frame, opposite(side)));

  if (!divider) return;

  const share = dividerShare(divider, dividerMiddle(divider));
  const by = side === 'left' || side === 'up' ? -DIVIDER_STEP : DIVIDER_STEP;
  const position = dividerPosition(divider, share + by);

  commit({ layout: resizePanes(shown.layout, divider, dividerShare(divider, position)) });
};

export const maximize = (id = state().split?.layout.focused) => {
  const { split: shown } = state();

  if (!shown || id === undefined) return;

  const layout = toggleMaximized(shown.layout, id);

  glide(() => commit({ layout }));
  announce(layout.maximized ? 'Pane maximized' : 'Panes restored', 'polite');
  reveal(id);
};

export const even = () => {
  const { split: shown } = state();

  if (shown) glide(() => commit({ layout: evenPanes(shown.layout) }));
};

export const change = (id = state().split?.layout.focused) => {
  if (id === undefined || state().split?.contents[id]?.kind === 'empty') return;

  focus(id);
  commit({ picking: id });
};

export const place = async (item: { pane: string } | { href: string }, { target }: PaneDrop) => {
  if ('pane' in item) {
    const shown = state().split;

    // oxlint-disable-next-line visor/comments -- a pane can close while it is carried, as a terminal does when its shell ends
    if (!shown || !tabOf(shown, item.pane)) return;

    const tab = shown.tabs.find(({ id }) => id === shown.tab);
    const layout = movedLayout(shown.layout, item.pane, target, shown.room);

    if (tab && layout) moveInto(item.pane, { ...tab, layout });

    return;
  }

  if (target.kind === 'onto') {
    const { split: shown, appRouter } = state();

    if (shown) await fill(target.pane, item);
    else await appRouter?.navigate({ href: item.href });

    return;
  }

  await addPage(
    item.href,
    (id) => (layout, room) =>
      target.kind === 'beside'
        ? splitPane(layout, target.pane, target.side, id, room)
        : splitEdge(layout, target.side, id, room),
  );
};

export const resize = (layout: PaneLayout) => commit({ layout });

export const measure = (room: PaneFrame) => {
  const shown = state().split?.room;

  if (shown && (shown.width !== room.width || shown.height !== room.height)) commit({ room });
};

type SavedPane = SavedPanes['contents'][string];

const restoredContent = (
  kept: SavedPane | undefined,
  page: (href: string) => PageRouter,
  open: ReadonlySet<string> | undefined,
): PaneContent => {
  if (kept?.href !== undefined) return { kind: 'page', router: page(kept.href), ready: false };

  if (kept?.rex) return { kind: 'rex', ...kept.rex, recent: [] };

  if (kept?.shell === undefined) return { kind: 'empty' };

  return open && !open.has(kept.shell)
    ? { kind: 'empty', reason: GONE }
    : { kind: 'terminal', shell: kept.shell, folder: kept.folder ?? '' };
};

const soundTabs = (tabs: readonly PaneTab[]) => {
  const ids = tabs.flatMap(panesOf);

  return (
    tabs.length <= PANE_LIMITS.workspaces &&
    new Set(ids).size === ids.length &&
    tabs.every(({ layout }) => soundLayout(layout))
  );
};

// oxlint-disable-next-line visor/comments -- one at a time, so the tab shown keeps the network
const openBehind = async (panes: readonly string[]) => {
  for (const id of panes) {
    const content = state().split?.contents[id];

    if (content?.kind === 'page' && !content.ready) await arrive(id, content.router);
  }
};

const restoreNow = async ({ tab, tabs, contents }: SavedPanes) => {
  const { appRouter, area } = state();
  const front = tabs.find(({ id }) => id === tab);

  if (!appRouter || !area || !front || !soundTabs(tabs)) return;

  await idle(appRouter);

  const { href, search } = appRouter.history.location;
  const { layout } = front;
  const inFront = panesOf(front);
  const ids = tabs.flatMap(panesOf);
  // oxlint-disable-next-line visor/comments -- the saved order is the DOM order
  const order = [...new Set([...Object.keys(contents), ...ids])].filter((id) => ids.includes(id));

  const page = [layout.focused, ...layout.focusOrder].find(
    (id) => inFront.includes(id) && contents[id]?.href !== undefined,
  );

  if (ids.length === 1 && page) return;

  const open = order.some((id) => contents[id]?.shell !== undefined)
    ? await openShells()
    : undefined;

  const pageAt = (to: string) => pageRouter(appRouter, to);

  const loaded = async (content: PaneContent): Promise<PaneContent> => {
    if (content.kind !== 'page') return content;

    await content.router.load();

    return { ...content, ready: true };
  };

  const restored = Object.fromEntries(
    await Promise.all(
      order.map(async (id) => {
        // oxlint-disable-next-line visor/comments -- the page pane opens at the address itself, not the saved copy
        const content = restoredContent(id === page ? { href } : contents[id], pageAt, open);

        return [id, inFront.includes(id) ? await loaded(content) : content] as const;
      }),
    ),
  );

  const shown = page === undefined ? undefined : restored[page];
  const router = shown?.kind === 'page' ? shown.router : pageAt(href);

  if (!shown) await router.load();

  const { href: now } = appRouter.history.location;

  if (state().split || (now !== href && !inWorkspace(appRouter, now))) return;

  restRouter(appRouter);
  carryOutsideCode(appRouter.history, router.history);
  paneWindow.setState({
    home: page ?? layout.focused,
    split: settled({
      tabs,
      tab: front.id,
      layout,
      contents: restored,
      order,
      room: measureRoom(area),
      frames: {},
      page,
      router,
      dock: dockOf(search),
    }),
  });
  startBridge(appRouter, bridge, page);

  // oxlint-disable-next-line visor/comments -- the sidebar works while the panes load, which takes a while from a remote Visor
  if (now !== href) router.history.push(now);

  void openBehind(order.filter((id) => !inFront.includes(id)));
};

export const restore = (saved: SavedPanes) => inTurn(() => restoreNow(saved));

export const dissolve = async () => {
  const { split: shown, appRouter } = state();

  if (shown && appRouter) {
    stopBridge();
    wakeRouter(appRouter);
    await appRouter.load();
  }

  lastFocus.clear();
  paneWindow.setState({ split: undefined, away: false, closed: [] });
};
