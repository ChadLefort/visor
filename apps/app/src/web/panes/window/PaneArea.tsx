import { RouterContextProvider, useRouter, useRouterState } from '@tanstack/react-router';
import { viewById } from '@visor/shared/navigation/views';
import { paneFrames } from '@visor/shared/panes/pane-frames';
import { PANE_GAP } from '@visor/shared/panes/pane-gap';
import { CommandScope, useCommands } from '@visor/ui/commands/registry';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { AppWindow, Columns2, Plus, RotateCcw, Rows2 } from 'lucide-react';
import { lazy, Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import type { CSSProperties, RefObject } from 'react';

import type { TicketsSheet } from '~/web/dashboard/WorkspaceContent';
import { WorkspacePage } from '~/web/dashboard/WorkspacePage';
import { viewFromPath } from '~/web/router/search';

import { useSavedPanes } from '../saved/saved-panes';
import { panesOf, tabOf } from '../tabs/tab-state';
import { PaneHeader, PanePicker, panes, PaneStage, tabs } from './load-stage';
import { paneCommand } from './pane-command';
import {
  inWorkspace,
  onlyShown,
  PAGE_DRAG,
  PaneContext,
  paneWindow,
  tiled,
  useCanSplit,
  usePaneWindow,
} from './pane-window';
import type { PaneContent, PaneTab, SplitState } from './pane-window';
import { usePaneCovered } from './usePaneCovered';
import './assets/pane-area.css';

const PaneDrops = lazy(() =>
  import('../drag/PaneDrops').then((module) => ({ default: module.PaneDrops })),
);

const PaneTerminal = lazy(() =>
  import('../terminal/PaneTerminal').then((module) => ({ default: module.PaneTerminal })),
);

const PaneRex = lazy(() =>
  import('../rex/PaneRex').then((module) => ({ default: module.PaneRex })),
);

type PaneBodyProps = {
  id: string;
  content: PaneContent | undefined;
  current: boolean;
  shown: boolean;
  tickets: TicketsSheet;
};

const PaneBody = ({ id, content, current, shown, tickets }: PaneBodyProps) => {
  const active = useRouter();

  if (content?.kind === 'terminal') {
    return (
      <Suspense>
        <PaneTerminal id={id} content={content} />
      </Suspense>
    );
  }

  if (content?.kind === 'rex') {
    return (
      <Suspense>
        <PaneRex id={id} content={content} />
      </Suspense>
    );
  }

  if (content?.kind === 'empty') return <PanePicker id={id} />;

  if (content && !content.ready) return null;

  return (
    <RouterContextProvider router={content?.router ?? active}>
      <PaneContext value={{ id, current, tiled: shown }}>
        <CommandScope value={current}>
          <WorkspacePage tickets={tickets} />
        </CommandScope>
      </PaneContext>
    </RouterContextProvider>
  );
};

const usePaneName = (content: PaneContent | undefined) => {
  const active = useRouter();
  const router = content?.kind === 'page' ? content.router : active;
  const path = useRouterState({ router, select: (state) => state.location.pathname });
  const view = viewFromPath(path);

  if (content?.kind === 'terminal') return { title: 'Terminal', view: undefined };

  if (content?.kind === 'rex') return { title: 'Rex', view: undefined };

  if (content?.kind === 'empty') return { title: 'New pane', view: undefined };

  return { title: viewById(view).title, view };
};

const placeOf = (split: SplitState, tab: PaneTab, id: string): CSSProperties => {
  const { layout, room = split.room } = tab;
  const shown = tab.id === split.tab;
  const whole = layout.maximized === id;

  if (shown && whole) return { inset: 0, zIndex: 1 };

  const frames = shown ? split.frames : paneFrames(layout.root, room).panes;
  const frame = whole ? room : frames[id];

  return {
    left: frame?.x,
    top: frame?.y,
    width: frame?.width,
    height: frame?.height,
  };
};

type Name = ReturnType<typeof usePaneName>;

const tileOf = (
  split: SplitState,
  tab: PaneTab,
  id: string,
  { title, view }: Name,
  { current, away, covered }: { current: boolean; away: boolean; covered: boolean },
) => {
  const inTab = panesOf(tab);

  return {
    className: `app-shell pane${view === 'code' ? ' code-mode' : ''}`,
    role: 'group',
    'aria-label': `${title}, pane ${inTab.indexOf(id) + 1} of ${inTab.length}`,
    'data-vim-tile': current ? 'current' : 'other',
    tabIndex: -1,
    'data-behind': away || tab.id !== split.tab || undefined,
    inert: covered,
    style: placeOf(split, tab, id),
  };
};

type PaneProps = { id: string; tickets: TicketsSheet };

const Pane = ({ id, tickets }: PaneProps) => {
  const split = usePaneWindow((state) => state.split);
  const narrow = useIsMobile();
  const content = split?.contents[id];
  const away = narrow && split !== undefined && onlyShown(split) !== id;
  const tab = split && tiled(split) && (away || !narrow) ? tabOf(split, id) : undefined;
  const current = !split || split.page === id;
  const name = usePaneName(content);
  const covered = usePaneCovered(id);

  return (
    <div
      {...(split && tab
        ? tileOf(split, tab, id, name, { current, away, covered })
        : { className: 'pane' })}
      data-pane={id}
    >
      {tab && <PaneHeader id={id} />}
      <PaneBody
        id={id}
        content={content}
        current={current}
        shown={Boolean(tab)}
        tickets={tickets}
      />
      {tab && split?.picking === id && <PanePicker id={id} />}
    </div>
  );
};

const useSplitCommands = () => {
  const allowed = useCanSplit();
  const closed = usePaneWindow((state) => state.closed.length > 0);

  const split = (side: 'right' | 'down') => () =>
    void panes().then((actions) => actions.split(side));

  useCommands(
    allowed
      ? [
          paneCommand('panes.new-pane', Plus, () => {
            void panes().then((actions) => actions.openPane());
          }),
          paneCommand('panes.new-tab', AppWindow, () => {
            void tabs().then((actions) => actions.newTab());
          }),
          paneCommand('panes.split-right', Columns2, split('right')),
          paneCommand('panes.split-down', Rows2, split('down')),
          ...(closed
            ? [
                paneCommand('panes.reopen', RotateCcw, () => {
                  void panes().then((actions) => actions.reopen());
                }),
              ]
            : []),
        ]
      : [],
  );
};

// oxlint-disable-next-line visor/comments -- a browser tells a link's address as its drag starts and at its drop, never on the way
const markPageLink = ({ dataTransfer, target }: DragEvent) => {
  const { appRouter } = paneWindow.getState();

  if (!(target instanceof HTMLAnchorElement) || !appRouter) return;

  const { origin, pathname, search, hash } = target;

  if (origin === location.origin && inWorkspace(appRouter, pathname)) {
    dataTransfer?.setData(PAGE_DRAG, `${pathname}${search}${hash}`);
  }
};

const useDragStart = (area: RefObject<HTMLElement | null>) => {
  const allowed = useCanSplit();

  useEffect(() => {
    // oxlint-disable-next-line visor/comments -- a page alone can end above the bottom of the window
    const element = area.current?.parentElement;

    if (!element || !allowed) return undefined;

    const enter = ({ dataTransfer }: DragEvent) => {
      if (dataTransfer?.types.includes(PAGE_DRAG)) paneWindow.setState({ dragging: true });
    };

    window.addEventListener('dragstart', markPageLink);
    element.addEventListener('dragenter', enter);

    return () => {
      window.removeEventListener('dragstart', markPageLink);
      element.removeEventListener('dragenter', enter);
    };
  }, [area, allowed]);
};

export const PaneArea = ({ tickets }: { tickets: TicketsSheet }) => {
  const area = useRef<HTMLDivElement>(null);
  const narrow = useIsMobile();
  const home = usePaneWindow((state) => state.home);
  const order = usePaneWindow((state) => state.split?.order);
  const shown = usePaneWindow((state) => tiled(state.split));
  const working = usePaneWindow((state) => Boolean(state.split) && !state.away);
  const dragging = usePaneWindow((state) => state.dragging);
  const restoring = usePaneWindow((state) => state.restoring);

  useSplitCommands();
  useDragStart(area);
  useSavedPanes();

  useLayoutEffect(() => {
    paneWindow.setState({ area: area.current ?? undefined });
  }, []);

  return (
    <div
      ref={area}
      className="panes"
      data-tiled={(!narrow && shown) || undefined}
      style={{ margin: PANE_GAP, visibility: restoring ? 'hidden' : undefined }}
    >
      {(order ?? [home]).map((id) => (
        <Pane key={id} id={id} tickets={tickets} />
      ))}
      {working && !narrow && <PaneStage area={area} />}
      {(working || dragging) && (
        <Suspense>
          <PaneDrops area={area} />
        </Suspense>
      )}
    </div>
  );
};
