import type { Dashboard } from '@visor/shared/home/dashboard';
import { isItemPage } from '@visor/shared/navigation/web-shell';
import type { PaneDropTarget } from '@visor/shared/panes/pane-drop';
import { paneFrames } from '@visor/shared/panes/pane-frames';
import type { PaneFrame } from '@visor/shared/panes/pane-frames';
import { PANE_GAP } from '@visor/shared/panes/pane-gap';
import { movePane, moveToEdge, swapPanes } from '@visor/shared/panes/pane-layout';
import type { PaneLayout } from '@visor/shared/panes/pane-layout';
import type { PaneNode } from '@visor/shared/panes/pane-tree';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { workLanding } from '~/web/router/workspace-state';

import { paneWindow } from '../window/pane-window';
import type { PageRouter, SplitState } from '../window/pane-window';

const pageIn = ({ layout, contents, order }: SplitState) =>
  [layout.focused, ...layout.focusOrder, ...order].find((id) => {
    const content = contents[id];

    return content?.kind === 'page' && content.ready;
  });

export const settled = (split: SplitState): SplitState => {
  const page = pageIn(split);
  const content = page === undefined ? undefined : split.contents[page];

  return {
    ...split,
    page,
    router: content?.kind === 'page' ? content.router : split.router,
    frames: paneFrames(split.layout.root, split.room).panes,
  };
};

export const commit = (change: Partial<SplitState>) => {
  const { split } = paneWindow.getState();

  if (split) paneWindow.setState({ split: settled({ ...split, ...change }) });
};

export const newPane = () => {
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
  if (target.kind === 'onto') return swapPanes(layout, pane, target.pane);

  return target.kind === 'beside'
    ? movePane(layout, pane, target.pane, target.side, room)
    : moveToEdge(layout, pane, target.side, room);
};

export const measureRoom = (area: HTMLElement): PaneFrame => {
  const top = (area.querySelector('main')?.getBoundingClientRect().top ?? 0) + window.scrollY;
  const dock = area.parentElement?.querySelector(':scope > .terminal-panel:not([data-full])');

  return {
    x: 0,
    y: 0,
    width: (area.parentElement?.clientWidth ?? 0) - 2 * PANE_GAP,
    height: window.innerHeight - top - (dock?.clientHeight ?? 0) - 2 * PANE_GAP,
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
