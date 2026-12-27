import type { RegisteredRouter } from '@tanstack/react-router';
import type { PaneFrame } from '@visor/shared/panes/pane-frames';
import type { PaneLayout } from '@visor/shared/panes/pane-layout';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { createContext, use } from 'react';
import { createStore, useStore } from 'zustand';

import { PhoneHostContext, useMacHost } from '~/web/phone-host/phone-host';

export type PageRouter = RegisteredRouter;

export type PaneContent =
  // oxlint-disable-next-line visor/comments -- ready: the router's first load has matches to draw
  | { kind: 'page'; router: PageRouter; ready: boolean }
  | { kind: 'terminal'; shell: string; folder: string }
  // oxlint-disable-next-line visor/comments -- recent: its splits, the last used first
  | { kind: 'rex'; session: string; window: string; recent: readonly string[] }
  // oxlint-disable-next-line visor/comments -- what Esc puts back: the layout before, or for a new tab's pane the tab it came from
  | { kind: 'empty'; reason?: string; before?: PaneLayout; from?: string };

export type PaneTab = {
  id: string;
  name?: string;
  layout: PaneLayout;
  // oxlint-disable-next-line visor/comments -- the room it was last shown in, which it keeps behind, as laying out every tab's pages at each step of a resize is slow
  room?: PaneFrame;
};

export type SplitState = {
  tabs: readonly PaneTab[];
  // oxlint-disable-next-line visor/comments -- the tab shown, whose layout and frames these are; the rest is every tab's
  tab: string;
  layout: PaneLayout;
  contents: Readonly<Record<string, PaneContent>>;
  // oxlint-disable-next-line visor/comments -- moving a node in the DOM reloads its frames and loses its scroll
  order: readonly string[];
  room: PaneFrame;
  frames: Readonly<Record<string, PaneFrame>>;
  page: string | undefined;
  router: PageRouter;
  dock?: 'open' | 'full';
  picking?: string;
};

export type ClosedPane = {
  id: string;
  content: PaneContent;
  // oxlint-disable-next-line visor/comments -- none for what gave its place to something else
  place?: { before: PaneLayout; after: PaneLayout };
};

export type ClosedTab = { tab: PaneTab; at: number; contents: SplitState['contents'] };

type PaneWindow = {
  // oxlint-disable-next-line visor/comments -- panes make their routers from it outside React
  appRouter?: PageRouter;
  area?: HTMLElement;
  home: string;
  split?: SplitState;
  away: boolean;
  restoring: boolean;
  dragging: boolean;
  renaming?: string;
  closed: readonly (ClosedPane | ClosedTab)[];
};

export const paneWindow = createStore<PaneWindow>()(() => ({
  // oxlint-disable-next-line visor/comments -- objects list array-index keys first, so no id may be all digits
  home: 'a0000000',
  away: false,
  restoring: false,
  dragging: false,
  closed: [],
}));

export const inWorkspace = (app: PageRouter, href: string) =>
  app.getMatchedRoutes(href.split(/[?#]/)[0] ?? '')[0].some(({ id }) => id === '/_workspace');

export const usePaneWindow = <T>(select: (state: PaneWindow) => T) => useStore(paneWindow, select);

export const tiled = (split: SplitState | undefined) =>
  Boolean(
    split && (split.order.length > 1 || split.contents[split.order[0] ?? '']?.kind !== 'page'),
  );

// oxlint-disable-next-line visor/comments -- the window's address while split: the page pane's, with the docked terminal
export const addressOf = ({ router, dock }: SplitState) => {
  const { href } = router.history.location;

  if (!dock) return href;

  const [address = '', ...hash] = href.split('#');
  const joined = `${address}${address.includes('?') ? '&' : '?'}terminal=${dock}`;

  return [joined, ...hash].join('#');
};

// oxlint-disable-next-line visor/comments -- a window at phone width has room for one pane
export const onlyShown = ({ page, layout }: SplitState) => page ?? layout.focused;

export const useTiled = () => {
  const shown = usePaneWindow(({ split }) => tiled(split));

  return !useIsMobile() && shown;
};

// oxlint-disable-next-line visor/comments -- the native apps show single pages of it in panes of their own
export const useWebWindow = () => {
  const mac = useMacHost();
  const phone = use(PhoneHostContext);

  return !mac && !phone;
};

export const useCanSplit = () => {
  const web = useWebWindow();
  const narrow = useIsMobile();

  return web && !narrow;
};

export const useTabbed = () => {
  const several = usePaneWindow(({ split }) => (split?.tabs.length ?? 1) > 1);

  return useCanSplit() && several;
};

export const PaneContext = createContext<
  // oxlint-disable-next-line visor/comments -- current: it is the page pane
  { id: string; current: boolean; tiled: boolean } | undefined
>(undefined);

export const PAGE_DRAG = 'application/x-visor-page';
