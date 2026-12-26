import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate, useRouter, useSearch } from '@tanstack/react-router';
import type { RouterHistory } from '@tanstack/react-router';
import type { HistoryDirection } from '@visor/editor/file-editor/file-opener';
import { codeDirectoriesOptions } from '@visor/editor/queries';
import { workspace } from '@visor/editor/workspace/store';
import { useEffect } from 'react';
import { useStore } from 'zustand';

import { useConversationRow } from '~/web/archive/archive';
import { useDashboard } from '~/web/data/dashboard';
import type { DashboardSearch } from '~/web/router/search';
import { useDashboardView, useSelectedTicket, workLanding } from '~/web/router/workspace-state';

// Where the owner was before Code, so closing it goes back there rather than to the last file.
const outsideCode = new WeakMap<RouterHistory, string>();

const useTrackOutsideCode = () => {
  const { history } = useRouter();
  const { pathname, href } = useLocation();

  useEffect(() => {
    if (pathname !== '/code') outsideCode.set(history, href);
  }, [history, pathname, href]);
};

export const carryOutsideCode = (from: RouterHistory, to: RouterHistory) => {
  const kept = outsideCode.get(from);

  if (kept === undefined) outsideCode.delete(to);
  else outsideCode.set(to, kept);
};

type SteppableHistory = Pick<
  RouterHistory,
  'back' | 'forward' | 'canGoBack' | 'location' | 'subscribe'
>;

const historyMax = new WeakMap<SteppableHistory, number>();

const trackRouterHistory = (routeHistory: SteppableHistory) => {
  const tracked = historyMax.get(routeHistory);

  if (tracked !== undefined) return tracked;

  const initial = routeHistory.location.state.__TSR_index;

  historyMax.set(routeHistory, initial);
  routeHistory.subscribe(({ location, action }) => {
    const index = location.state.__TSR_index;
    const previous = historyMax.get(routeHistory) ?? index;

    historyMax.set(routeHistory, action.type === 'PUSH' ? index : Math.max(previous, index));
  });

  return initial;
};

const useTrackRouterHistory = () => {
  const router = useRouter();

  useEffect(() => {
    trackRouterHistory(router.history);
  }, [router.history]);
};

export const useCodeEverywhere = () => {
  useTrackOutsideCode();
  useTrackRouterHistory();
};

export const stepRouterHistory = (routeHistory: SteppableHistory, direction: HistoryDirection) => {
  const max = trackRouterHistory(routeHistory);

  if (direction === 'back') {
    if (!routeHistory.canGoBack()) return false;

    routeHistory.back();

    return true;
  }

  if (routeHistory.location.state.__TSR_index >= max) return false;

  routeHistory.forward();

  return true;
};

export const useCloseCode = () => {
  const router = useRouter();

  return () => router.history.push(outsideCode.get(router.history) ?? '/');
};

export const useRememberDirectory = (directory: string | undefined) => {
  useEffect(() => {
    if (directory) workspace.setState({ folder: directory });
  }, [directory]);
};

export const useCodeDirectory = (enabled = true) => {
  const dashboard = useDashboard().data;
  const [view] = useDashboardView();
  const [key] = useSelectedTicket();
  const search: { folder?: string; project?: string } = useSearch({ strict: false });
  const viewing = view === 'code' ? search.folder : undefined;
  const directories = useQuery({ ...codeDirectoriesOptions, enabled });
  const remembered = useStore(workspace, (state) => state.folder);

  const shown = key ?? workLanding(dashboard, view, search.project).key;

  const item = useConversationRow(dashboard, shown);

  const preferred = viewing ?? item?.workspace ?? item?.repository ?? search.project ?? remembered;

  const directory =
    !directories.data && viewing
      ? viewing
      : directories.data?.some((candidate) => candidate.path === preferred)
        ? preferred
        : directories.data?.[0]?.path;

  return { folder: directory, folders: directories };
};

export const useCodeTerminal = (active: boolean) => {
  const { folder: directory, folders: directories } = useCodeDirectory(active);
  const match = active ? directories.data?.find((item) => item.path === directory) : undefined;

  return match && { id: match.terminal, folder: match.path };
};

export const useOpenCode = () => {
  const navigate = useNavigate();

  return (directory: string, file?: string, line?: number) => {
    void navigate({
      to: '/code',
      search: (previous: DashboardSearch) => ({
        terminal: previous.terminal,
        folder: directory,
        file,
        line,
      }),
    });
  };
};
