import { viewById } from '@visor/shared/navigation/views';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';
import { use } from 'react';

import { useArchivedLookup } from '~/web/archive/archive';
import { useDashboard } from '~/web/data/dashboard';
import { useHostPaused } from '~/web/instances/useHostPaused';
import { panes } from '~/web/panes/window/load-stage';
import { PaneContext, useTiled } from '~/web/panes/window/pane-window';
import {
  isChatKey,
  movedItemView,
  useDashboardView,
  useOpenView,
  useSelectedTicket,
  useWorkspaceSearch,
  useZenMode,
  workLanding,
} from '~/web/router/workspace-state';

export const usePage = () => {
  const dashboard = useDashboard();
  const [requestedKey, select] = useSelectedTicket();
  const [view, setView] = useDashboardView();

  const [archived] = useArchivedLookup(
    dashboard.data,
    requestedKey && !CHAT_ID.test(requestedKey) ? [requestedKey] : [],
  );

  // oxlint-disable-next-line visor/comments -- the router changes address after the data does
  // One that changed kind stays open while its address catches up, rather than the list showing.
  // It's read against the view the key came from, not the one the router is on its way to.
  const openView = useOpenView();
  const moved = movedItemView(dashboard.data, requestedKey, openView);

  const chatKey =
    requestedKey && (moved || isChatKey(dashboard.data, requestedKey, archived))
      ? requestedKey
      : '';

  const landing = workLanding(dashboard.data, view, useWorkspaceSearch().project);
  const selected = view === 'chat' ? chatKey : (requestedKey ?? landing.key ?? '');
  const panel = Boolean(viewById(view).panel);

  const [focus, setFocus, leftZen] = useZenMode(requestedKey ?? landing.key, landing.pending);
  const pane = use(PaneContext);
  const tiled = useTiled();
  const zen = focus && !panel && !tiled;

  const setZen = tiled
    ? () => void panes().then((actions) => actions.maximize(pane?.id))
    : setFocus;

  const paused = useHostPaused();

  const onLocalTaskDeleted = (id: string) => {
    if (requestedKey === id) setView(view);
  };

  return {
    dashboard,
    select,
    view,
    selected,
    panel,
    zen,
    setZen,
    paused,
    onLocalTaskDeleted,
    requestedKey,
    moved,
    leftZen,
  };
};

export type Page = ReturnType<typeof usePage>;
