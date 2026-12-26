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
import type { PaneShellPlace } from '@visor/shared/terminal/terminals';
import { toast } from '@visor/ui/toasts/toast';
import { announce } from 'react-aria/private/live-announcer/LiveAnnouncer';

import { carryOutsideCode } from '~/web/code/hooks';

import type { SavedPanes } from '../saved/saved-panes';
import { openShells, startShell } from '../terminal/pane-shells';
import { addressOf, inWorkspace, paneWindow, tiled } from '../window/pane-window';
import type { ClosedPane, PageRouter, PaneContent } from '../window/pane-window';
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
  commit,
  holderOf,
  measureRoom,
  movedLayout,
  newPane,
  paneElement,
  sameTree,
  settled,
  soleOf,
} from './split-state';

type Place = (layout: PaneLayout, room: PaneFrame) => PaneLayout | undefined;

type Content = (before: PaneLayout) => PaneContent;

type Filling = { href: string } | { shell: string; folder: string };

const GONE = 'That terminal has closed.';

const state = () => paneWindow.getState();

const lastFocus = new Map<string, HTMLElement>();

// oxlint-disable-next-line visor/comments -- browsers refuse focus on what isn't drawn yet, or was drawn and is gone
const reveal = (id: string) =>
  requestAnimationFrame(() => {
    const pane = paneElement(id);
    const main = pane?.querySelector<HTMLElement>('[data-autofocus], [data-terminal-host], main');

    for (const target of [lastFocus.get(id), main, pane]) {
      if (pane?.contains(document.activeElement)) return;

      target?.focus({ preventScroll: true });
    }
  });

export const focus = (id: string, { dom = false }: { dom?: boolean } = {}) => {
  const { split } = state();

  if (!split?.contents[id]) return;

  if (split.layout.focused !== id) {
    commit({
      layout: focusPane(split.layout, id),
      picking: split.picking === id ? id : undefined,
    });
  }

  if (dom) reveal(id);
};

export const enter = (target: Element) => {
  // oxlint-disable-next-line visor/comments -- the code editor marks its own parts with data-pane too
  const pane = target.closest<HTMLElement>('.panes > [data-pane]');
  const id = pane?.dataset.pane;

  if (!id) return;

  // oxlint-disable-next-line visor/comments -- a press lands on text too, which can't take focus back
  if (target instanceof HTMLElement && target !== pane && target === document.activeElement) {
    lastFocus.set(id, target);
  }

  focus(id);
};

const paneOfRouter = (router: PageRouter) =>
  state().split?.order.find((id) => {
    const content = state().split?.contents[id];

    return content?.kind === 'page' && content.router === router;
  });

// oxlint-disable-next-line visor/comments -- the sidebar and palette navigate the page pane's router
const fillWaiting = (router: PageRouter, path: string) => {
  const { split } = state();

  if (split?.router !== router || isApplying()) return false;

  const { page, picking } = split;
  const { focused } = split.layout;
  const changing = picking === focused;

  // oxlint-disable-next-line visor/comments -- focused but not the page pane, it is empty, still loading or a terminal
  const waiting =
    !page || (focused !== page && (changing || split.contents[focused]?.kind !== 'terminal'));

  if (picking !== undefined && (changing || picking === page)) commit({ picking: undefined });

  if (!waiting) return false;

  void fill(focused, { href: path });

  return true;
};

// oxlint-disable-next-line visor/comments -- a conversation and Code are open in one pane at a time
const showHolder = (app: PageRouter, path: string, besides?: string) => {
  const sole = soleOf(app, path);
  const holder = holderOf(sole, besides);

  if (!holder) return false;

  focus(holder, { dom: true });

  const content = state().split?.contents[holder];

  if (sole === '/code' && content?.kind === 'page') content.router.history.replace(path);

  return true;
};

const take = (router: PageRouter, path: string, how: Step) => {
  const { split, away, appRouter } = state();

  if (!split || away || !appRouter) return false;

  if (how !== 'go' && !inWorkspace(appRouter, path)) {
    appRouter.history[how](path);

    return true;
  }

  if (how === 'replace') return false;

  return (
    (how === 'push' && fillWaiting(router, path)) ||
    showHolder(appRouter, path, paneOfRouter(router))
  );
};

const pageRouter = (app: PageRouter, href: string) =>
  makeRouter(app, href, {
    take,
    moved: (router, action) => {
      const id = paneOfRouter(router);

      if (id) paneMoved(id, router, action);
    },
  });

const bridge = {
  focus: (id: string) => focus(id),
  open: (id: string, href: string) => void fill(id, { href }),
};

const refuse = (layout: PaneLayout) =>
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

const begin = async (id: string, place: Place, content: Content): Promise<boolean> => {
  const { appRouter, area, home } = state();

  if (!appRouter || !area) return false;

  await idle(appRouter);

  const { href, search } = appRouter.history.location;

  if (!inWorkspace(appRouter, href)) return false;

  const room = measureRoom(area);
  const alone = paneLayout(home);
  const layout = place(alone, room);

  if (!layout) {
    refuse(alone);

    return false;
  }

  const router = pageRouter(appRouter, href);

  await router.load();

  if (appRouter.history.location.href !== href) return begin(id, place, content);

  const { activeElement } = document;

  if (activeElement instanceof HTMLElement && area.contains(activeElement)) {
    lastFocus.set(home, activeElement);
  }

  restRouter(appRouter);
  carryOutsideCode(appRouter.history, router.history);
  glide(() =>
    holdPlaces(home, () =>
      paneWindow.setState({
        split: settled({
          layout,
          contents: { [home]: { kind: 'page', router, ready: true }, [id]: content(alone) },
          order: [home, id],
          room,
          frames: {},
          page: home,
          router,
          dock: dockOf(search),
        }),
      }),
    ),
  );
  startBridge(appRouter, bridge, home);

  return true;
};

const addNow = async (id: string, place: Place, content: Content) => {
  const { split } = state();

  if (!split) return begin(id, place, content);

  const layout = place(split.layout, split.room);

  if (!layout) {
    refuse(split.layout);

    return false;
  }

  glide(() =>
    commit({
      layout,
      contents: { ...split.contents, [id]: content(split.layout) },
      order: [...split.order, id],
      picking: undefined,
    }),
  );

  return true;
};

let adding: Promise<unknown> = Promise.resolve();

const add = (id: string, place: Place, content: Content) => {
  const next = adding.then(async () => {
    const added = await addNow(id, place, content);

    if (added) announce('Pane opened', 'polite');

    return added;
  });

  adding = next.catch(() => {});

  return next;
};

const beside = (pane: string) => [
  { pane, side: 'right' as const },
  { pane, side: 'down' as const },
];

export const split = async (side: 'right' | 'down', from?: string) => {
  const id = newPane();

  await add(
    id,
    (layout, room) => splitPane(layout, from ?? layout.focused, side, id, room),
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

const keep = (pane: ClosedPane) => {
  if (pane.content.kind !== 'empty') {
    paneWindow.setState({ closed: [...state().closed, pane].slice(-10) });
  }
};

export const fill = async (id: string, what: Filling) => {
  const { split: shown, appRouter } = state();
  const content = shown?.contents[id];

  if (!shown || !content || !appRouter) return;

  if (!('href' in what)) {
    keep({ id: newPane(), content });
    commit({
      contents: { ...shown.contents, [id]: { kind: 'terminal', ...what } },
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
    focus(id);
    content.router.history.push(what.href);

    return;
  }

  const router = pageRouter(appRouter, what.href);

  keep({ id: newPane(), content });
  commit({ contents: { ...shown.contents, [id]: { kind: 'page', router, ready: false } } });
  await arrive(id, router);
};

const addPage = async (href: string, place: (id: string) => Place) => {
  const { appRouter } = state();

  if (!appRouter || showHolder(appRouter, href)) return;

  const id = newPane();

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

const remove = (id: string, layout: PaneLayout) => {
  const { split: shown } = state();

  if (!shown) return;

  const { [id]: _, ...contents } = shown.contents;

  lastFocus.delete(id);
  glide(() =>
    holdPlaces(layout.focused, () =>
      commit({
        layout,
        contents,
        order: shown.order.filter((other) => other !== id),
        picking: shown.picking === id ? undefined : shown.picking,
      }),
    ),
  );
  announce('Pane closed', 'polite');
  reveal(layout.focused);
  void handBack();
};

export const close = (id = state().split?.layout.focused) => {
  const { split: shown } = state();
  const content = id === undefined ? undefined : shown?.contents[id];

  if (!shown || id === undefined || !content) return;

  const layout = closePane(shown.layout, id);

  if (layout) {
    keep({ id, content, place: { before: shown.layout, after: layout } });
    remove(id, layout);
  } else if (content.kind !== 'page') {
    void fill(id, { href: shown.router.history.location.href });
  }
};

export const reopen = () => {
  const { closed, appRouter } = state();
  const last = closed.at(-1);

  if (!last || !appRouter) return;

  const forget = () =>
    paneWindow.setState({ closed: state().closed.filter((other) => other !== last) });

  const { content, place: spot } = last;

  const holder =
    content.kind === 'page'
      ? holderOf(soleOf(appRouter, content.router.history.location.href))
      : undefined;

  if (holder) {
    forget();
    focus(holder, { dom: true });

    return;
  }

  void add(
    last.id,
    (layout, room) =>
      spot && sameTree(layout.root, spot.after.root)
        ? focusPane(spot.before, last.id)
        : fitPane(layout, last.id, beside(layout.focused), room),
    () => content,
  ).then(async (added) => {
    if (!added) return;

    forget();
    reveal(last.id);

    if (content.kind === 'page' && !content.ready) await arrive(last.id, content.router);

    if (content.kind !== 'terminal' || (await openShells())?.has(content.shell) !== false) return;

    const now = state().split;

    if (now?.contents[last.id] === content) {
      commit({ contents: { ...now.contents, [last.id]: { kind: 'empty', reason: GONE } } });
    }
  });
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

  if (content?.kind !== 'empty') return;

  const rest = closePane(shown.layout, id);

  if (content.before && rest && sameTree(rest.root, content.before.root)) {
    remove(id, content.before);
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

export const openTerminal = async (id: string) => {
  const { split: shown, appRouter } = state();

  if (!shown || !appRouter) return;

  try {
    const shell = await startShell(shellPlace(appRouter, shown.router));
    const now = state().split;

    if (now && (now.picking === id || now.contents[id]?.kind === 'empty')) {
      await fill(id, { shell: shell.id, folder: shell.folder });
    }
  } catch (error) {
    toast.error("Couldn't open a terminal", { error });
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
  const next = across(side)?.next;

  if (next) focus(next, { dom: true });
};

const moved = (id: string, layout: PaneLayout | undefined) => {
  if (!layout) return;

  glide(() => commit({ layout }));
  announce('Pane moved', 'polite');
  reveal(id);
};

export const moveSide = (side: PaneSide) => {
  const at = across(side);

  if (!at) return;

  const { shown, focused, next } = at;

  moved(
    focused,
    next
      ? swapPanes(shown.layout, focused, next)
      : moveToEdge(shown.layout, focused, side, shown.room),
  );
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
  if (id === undefined) return;

  focus(id);
  commit({ picking: id });
};

export const place = async (item: { pane: string } | { href: string }, { target }: PaneDrop) => {
  if ('pane' in item) {
    const shown = state().split;

    if (shown) moved(item.pane, movedLayout(shown.layout, item.pane, target, shown.room));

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

const restoredContent = async (
  kept: SavedPane | undefined,
  load: (href: string) => Promise<PageRouter>,
  open: ReadonlySet<string> | undefined,
): Promise<PaneContent> => {
  if (kept?.href !== undefined) {
    return { kind: 'page', router: await load(kept.href), ready: true };
  }

  if (kept?.shell === undefined) return { kind: 'empty' };

  return open && !open.has(kept.shell)
    ? { kind: 'empty', reason: GONE }
    : { kind: 'terminal', shell: kept.shell, folder: kept.folder ?? '' };
};

export const restore = async ({ layout, contents }: SavedPanes) => {
  const { appRouter, area } = state();

  if (!appRouter || !area || !layout || !soundLayout(layout)) return;

  await idle(appRouter);

  const { href, search } = appRouter.history.location;
  const ids = leaves(layout.root);
  // oxlint-disable-next-line visor/comments -- the saved order is the DOM order
  const order = [...new Set([...Object.keys(contents), ...ids])].filter((id) => ids.includes(id));

  const page = [layout.focused, ...layout.focusOrder].find(
    (id) => ids.includes(id) && contents[id]?.href !== undefined,
  );

  if (ids.length === 1 && page) return;

  const load = async (to: string) => {
    const router = pageRouter(appRouter, to);

    await router.load();

    return router;
  };

  const open = order.some((id) => contents[id]?.shell !== undefined)
    ? await openShells()
    : undefined;

  const restored = Object.fromEntries(
    await Promise.all(
      order.map(async (id) => {
        // oxlint-disable-next-line visor/comments -- the page pane opens at the address itself, not the saved copy
        const kept = id === page ? { href } : contents[id];

        return [id, await restoredContent(kept, load, open)] as const;
      }),
    ),
  );

  const shown = page === undefined ? undefined : restored[page];
  const router = shown?.kind === 'page' ? shown.router : await load(href);

  // oxlint-disable-next-line visor/comments -- the owner split or moved on while it loaded
  if (state().split || appRouter.history.location.href !== href) return;

  restRouter(appRouter);
  carryOutsideCode(appRouter.history, router.history);
  paneWindow.setState({
    home: page ?? layout.focused,
    split: settled({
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
};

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
