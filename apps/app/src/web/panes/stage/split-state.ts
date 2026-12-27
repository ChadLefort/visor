import type { Dashboard } from '@visor/shared/home/dashboard';
import { isItemPage } from '@visor/shared/navigation/web-shell';
import type { PaneDropTarget } from '@visor/shared/panes/pane-drop';
import { paneFrames } from '@visor/shared/panes/pane-frames';
import type { PaneFrame } from '@visor/shared/panes/pane-frames';
import { PANE_GAP } from '@visor/shared/panes/pane-gap';
import {
  fitPane,
  movePane,
  moveToEdge,
  splitEdge,
  splitPane,
  swapPanes,
} from '@visor/shared/panes/pane-layout';
import type { PaneLayout } from '@visor/shared/panes/pane-layout';
import { leaves } from '@visor/shared/panes/pane-tree';
import type { PaneNode } from '@visor/shared/panes/pane-tree';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { workLanding } from '~/web/router/workspace-state';

import { paneWindow } from '../window/pane-window';
import type { PageRouter, SplitState } from '../window/pane-window';

const pageIn = ({ layout, contents }: SplitState) =>
  [layout.focused, ...layout.focusOrder, ...leaves(layout.root)].find((id) => {
    const content = contents[id];

    return content?.kind === 'page' && content.ready;
  });

export const settled = (split: SplitState): SplitState => {
  const page = pageIn(split);
  const content = page === undefined ? undefined : split.contents[page];

  return {
    ...split,
    tabs: split.tabs.map((tab) => {
      if (tab.id === split.tab) return { ...tab, layout: split.layout, room: split.room };

      return tab.room ? tab : { ...tab, room: split.room };
    }),
    page,
    router: content?.kind === 'page' ? content.router : split.router,
    frames: paneFrames(split.layout.root, split.room).panes,
  };
};

export const commit = (change: Partial<SplitState>) => {
  const { split } = paneWindow.getState();

  if (split) paneWindow.setState({ split: settled({ ...split, ...change }) });
};

export const beside = (pane: string) => [
  { pane, side: 'right' as const },
  { pane, side: 'down' as const },
];

export const newId = () => {
  const [letter = 0, ...rest] = crypto.getRandomValues(new Uint8Array(8));
  const hex = rest.map((byte) => (byte % 16).toString(16)).join('');

  return `${'abcdef'[letter % 6]}${hex}`;
};

export const paneElement = (id: string) =>
  paneWindow.getState().area?.querySelector<HTMLElement>(`:scope > [data-pane="${id}"]`);

export const paneMain = (id: string) => paneElement(id)?.querySelector('main');

export const movedLayout = (
  layout: PaneLayout,
  pane: string,
  target: PaneDropTarget,
  room: PaneFrame,
) => {
  const here = leaves(layout.root).includes(pane);

  // oxlint-disable-next-line visor/comments -- the Mac app puts a pane from another tab beside the one it is dropped on too
  if (target.kind === 'onto') {
    return here
      ? swapPanes(layout, pane, target.pane)
      : fitPane(layout, pane, beside(target.pane), room);
  }

  if (target.kind === 'along') {
    return here
      ? moveToEdge(layout, pane, target.side, room)
      : splitEdge(layout, target.side, pane, room);
  }

  return here
    ? movePane(layout, pane, target.pane, target.side, room)
    : splitPane(layout, target.pane, target.side, pane, room);
};

export const areaTop = (area: HTMLElement) =>
  (area.querySelector('main')?.getBoundingClientRect().top ?? 0) + window.scrollY;

export const measureRoom = (area: HTMLElement): PaneFrame => {
  const dock = area.parentElement?.querySelector(':scope > .terminal-panel:not([data-full])');

  return {
    x: 0,
    y: 0,
    width: (area.parentElement?.clientWidth ?? 0) - 2 * PANE_GAP,
    height: window.innerHeight - areaTop(area) - (dock?.clientHeight ?? 0) - 2 * PANE_GAP,
  };
};

const rounded = (node: PaneNode) =>
  JSON.stringify(node, (_, value: unknown) =>
    typeof value === 'number' ? Math.round(value * 10_000) : value,
  );

export const sameTree = (a: PaneNode, b: PaneNode) => rounded(a) === rounded(b);

export const conversationAt = (
  dashboard: Dashboard | undefined,
  path: string,
  project?: string,
) => {
  const key = path.split('/').at(-1) ?? '';

  if (isItemPage(path) && isTaskKey(key)) return key;

  return path === '/work' ? workLanding(dashboard, 'work', project).key : undefined;
};

// oxlint-disable-next-line visor/comments -- what only one pane at a time may show
export const soleOf = (app: PageRouter, href: string) => {
  const [path = '', search] = href.split('#')[0]?.split('?') ?? [];

  if (path === '/code') return path;

  const project = new URLSearchParams(search).get('project') ?? undefined;
  const dashboard = app.options.context.queryClient.getQueryData<Dashboard>(DASHBOARD_KEY);

  return conversationAt(dashboard, path, project);
};

export const holderOf = (sole: string | undefined, besides?: string) => {
  const { split, appRouter, home } = paneWindow.getState();

  if (!appRouter || sole === undefined) return undefined;

  const has = ({ history }: PageRouter) => soleOf(appRouter, history.location.href) === sole;

  if (!split) return has(appRouter) ? home : undefined;

  return split.order.find((id) => {
    const content = split.contents[id];

    return id !== besides && content?.kind === 'page' && has(content.router);
  });
};

export const shellHolder = (split: SplitState | undefined, shell: string) =>
  split?.order.find((id) => {
    const content = split.contents[id];

    return content?.kind === 'terminal' && content.shell === shell;
  });
