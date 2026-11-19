import { useQueryClient } from '@tanstack/react-query';
import {
  useLocation,
  useNavigate,
  useParams,
  useRouterState,
  useSearch,
} from '@tanstack/react-router';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';
import { isChat, type Ticket } from '@visor/shared/types';
import type { ViewId } from '@visor/shared/views';
import { carriesItem, ITEM_PATHS, type ItemView } from '@visor/shared/web-shell';
import { growOver, shrinkBack } from '@visor/ui/disclosure-motion';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { useEffect } from 'react';

import { cachedConversation } from '@/web/archive/archive';
import { DASHBOARD_KEY } from '@/web/data/query-keys';

import { type DashboardSearch, DashboardSearchSchema, viewFromPath, viewPath } from './search';

// A ticket continued as a chat, or a chat whose local task started, keeps its key, so the dashboard
// decides what an item is, or for one it doesn't list, like an archived chat, the item `known`.
export const isChatKey = (
  dashboard: Dashboard | undefined,
  key: string,
  known?: Pick<Ticket, 'kind'>,
) => {
  const item = conversationsOf(dashboard).find((candidate) => candidate.key === key) ?? known;

  return item ? isChat(item) : CHAT_ID.test(key);
};

// Chats open in Projects or Chat by whether they have a repository; tickets open in Development.
export const chatView = (
  dashboard: Dashboard | undefined,
  ticket: string,
  view?: ViewId,
  known?: Pick<Ticket, 'kind' | 'repository'>,
): ItemView => {
  if (!isChatKey(dashboard, ticket, known)) return 'conversation';

  const chat = dashboard?.chats?.find((item) => item.key === ticket) ?? known;

  if (chat) return chat.repository ? 'projects' : 'chat';

  return view === 'projects' ? 'projects' : 'chat';
};

/**
 * Where a listed conversation lives now when the view it's open in doesn't hold it, like a chat that
 * took on its split stages, staged work continued as a chat, or a project's chat opened under Chat
 * by a link from another instance; nothing while it fits.
 */
export const movedItemView = (
  dashboard: Dashboard | undefined,
  key: string | undefined,
  view: ViewId,
): ItemView | undefined => {
  const item = key
    ? conversationsOf(dashboard).find((candidate) => candidate.key === key)
    : undefined;

  if (!item || !carriesItem(view)) return undefined;

  const home = chatView(dashboard, item.key, view, item);

  return home === view ? undefined : home;
};

// Moving to another view or item keeps only the layout; one view's filters mean nothing, or
// something else, in another.
const layoutOnly = (previous: Record<string, unknown>): DashboardSearch => ({
  ...DashboardSearchSchema.parse(previous),
  project: undefined,
  link: undefined,
  prompt: undefined,
});

export const useDashboardView = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const view = viewFromPath(pathname);

  const setView = (next: ViewId) => {
    void navigate({
      to: viewPath(next),
      search: layoutOnly,
    });
  };

  return [view, setView] as const;
};

/**
 * The view of the page the router shows, from the same matches its params come from. While it
 * opens the next page, the location already has the next path but the params are still the open
 * page's, so a key goes with this view and never with the next one's: a chat's key read under
 * Development looks like a chat that moved.
 */
export const useOpenView = () =>
  viewFromPath(
    useRouterState({
      select: (state) => state.matches.at(-1)?.pathname ?? state.location.pathname,
    }),
  );

// The open chat or ticket comes from the path, under the view it belongs to.
export const useSelectedTicket = () => {
  const [view] = useDashboardView();
  const open = useOpenView();
  const params: { key?: string } = useParams({ strict: false });
  const navigate = useNavigate();
  const client = useQueryClient();
  const key = carriesItem(open) ? params.key : undefined;

  const select = (ticket: string) => {
    const dashboard = client.getQueryData<Dashboard>(DASHBOARD_KEY);

    void navigate({
      to: ITEM_PATHS[chatView(dashboard, ticket, view, cachedConversation(client, ticket))],
      params: { key: ticket },
      search: layoutOnly,
    });
  };

  return [key, select] as const;
};

/** Follows the open conversation to its new address in place, so its page never leaves it. */
export const useFollowItem = (key: string | undefined, moved: ItemView | undefined) => {
  const navigate = useNavigate();

  useEffect(() => {
    if (!key || !moved) return;

    void navigate({
      to: ITEM_PATHS[moved],
      params: { key },
      search: layoutOnly,
      replace: true,
      resetScroll: false,
    });
  }, [key, moved, navigate]);
};

// Layout state shared by every workspace view, in the search of whichever route is open.
export const useWorkspaceSearch = () => useSearch({ strict: false }) as DashboardSearch;

// Phones focus the conversation by default; the search only records a choice that differs.
export const useZenMode = () => {
  const { zen } = useWorkspaceSearch();
  const navigate = useNavigate();
  const isMobile = useIsMobile();

  const setZen = (enabled: boolean) => {
    const main = () => document.querySelector('.workspace-main');

    const go = () =>
      navigate({
        to: '.',
        search: (previous: DashboardSearch) => ({
          ...previous,
          zen: enabled === isMobile ? undefined : enabled,
        }),
      });

    // The conversation grows over the page to fill the window, or shrinks back onto its place, as
    // Markdown's focus mode does.
    if (enabled)
      growOver(main(), go, document.querySelector('.app-shell > .desktop-ticket-sidebar'));
    else shrinkBack(main, go);
  };

  return [zen ?? isMobile, setZen] as const;
};

// The terminal panel: closed, docked at the bottom or covering the window.
export const useTerminalLayout = () => {
  const { terminal } = useWorkspaceSearch();
  const navigate = useNavigate();

  const setTerminal = (next: DashboardSearch['terminal']) => {
    void navigate({
      to: '.',
      search: (previous: DashboardSearch) => ({ ...previous, terminal: next }),
      resetScroll: false,
    });
  };

  return [terminal, setTerminal] as const;
};
