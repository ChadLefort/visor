import { useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import {
  useLocation,
  useNavigate,
  useParams,
  useRouter,
  useRouterState,
  useSearch,
} from '@tanstack/react-router';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { ViewId } from '@visor/shared/navigation/views';
import {
  carriesItem,
  conversationPage,
  ITEM_PATHS,
  sectionView,
} from '@visor/shared/navigation/web-shell';
import type { ItemView } from '@visor/shared/navigation/web-shell';
import { sectionOf } from '@visor/shared/sections/sections';
import { CHAT_ID } from '@visor/shared/tasks/local-tasks';
import { growOver, shrinkBack } from '@visor/ui/controls/disclosure-motion';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { use, useEffect } from 'react';

import { cachedConversation } from '~/web/archive/archive';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PaneContext, paneWindow, usePaneWindow } from '~/web/panes/window/pane-window';
import { sectionHolding } from '~/web/sections/sections';
import { dockedSidebar, workspaceMain } from '~/web/shell/workspace-elements';

import { DashboardSearchSchema, viewFromPath, viewPath } from './search';
import type { DashboardSearch } from './search';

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

export const itemView = (
  dashboard: Dashboard | undefined,
  key: string,
  view?: ViewId,
  known?: Pick<Ticket, 'kind' | 'repository'>,
): ItemView => {
  const section = sectionHolding(dashboard, key) ?? (known && sectionOf(known));

  if (section) return sectionView(section);

  return CHAT_ID.test(key) && view !== 'work' ? 'chat' : 'work';
};

export const workLanding = (
  dashboard: Dashboard | undefined,
  view: ViewId,
  project: string | undefined,
) =>
  view === 'work' && !project
    ? { key: dashboard?.tickets[0]?.key, pending: !dashboard }
    : { key: undefined, pending: false };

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

  const home = itemView(dashboard, item.key, view, item);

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

// oxlint-disable-next-line visor/comments -- mid-navigation the router has the next path but the open page's params
/**
 * The view of the page the router shows, from the same matches its params come from. While it
 * opens the next page, the location already has the next path but the params are still the open
 * page's, so a key goes with this view and never with the next one's: a chat's key read under
 * Work looks like a chat that moved.
 */
export const useOpenView = () =>
  viewFromPath(
    useRouterState({
      select: (state) => state.matches.at(-1)?.pathname ?? state.location.pathname,
    }),
  );

const conversationView = (client: QueryClient, key: string, from: ViewId) =>
  itemView(
    client.getQueryData<Dashboard>(DASHBOARD_KEY),
    key,
    from,
    cachedConversation(client, key),
  );

export const useConversationPage = () => {
  const client = useQueryClient();
  const router = useRouter();

  return (key: string) =>
    conversationPage(
      conversationView(client, key, viewFromPath(router.state.location.pathname)),
      key,
    );
};

export const useSelectedTicket = () => {
  const [view] = useDashboardView();
  const open = useOpenView();
  const params: { key?: string } = useParams({ strict: false });
  const navigate = useNavigate();
  const client = useQueryClient();
  const key = carriesItem(open) ? params.key : undefined;
  const fromPage = use(PaneContext) !== undefined;

  const select = (ticket: string) => {
    void navigate({
      to: ITEM_PATHS[conversationView(client, ticket, view)],
      params: { key: ticket },
      search: layoutOnly,
      state: { fromPage },
    });
  };

  return [key, select] as const;
};

export const leaveConversation = (key: string) => {
  const { split, appRouter } = paneWindow.getState();

  const pages = split
    ? Object.values(split.contents).flatMap((content) =>
        content.kind === 'page' ? [content.router] : [],
      )
    : [appRouter];

  for (const router of pages) {
    const path = router?.history.location.pathname ?? '';
    const view = viewFromPath(path);

    if (!carriesItem(view) || decodeURIComponent(path.split('/').at(-1) ?? '') !== key) continue;

    void router?.navigate({ to: viewPath(view), search: layoutOnly, state: { fromPage: true } });
  }
};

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

export const useWorkspaceSearch = (): DashboardSearch => useSearch({ strict: false });

// Phones focus the conversation by default; the search only records a choice that differs.
export const useZenMode = (key: string | undefined, pending: boolean) => {
  const { zen } = useWorkspaceSearch();
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  // oxlint-disable-next-line visor/comments -- mid-navigation the router has the next path but the open page's params
  // Read against the open page, so a chat on its way in keeps focus.
  const open = useOpenView();
  const left = zen === true && !pending && !key && carriesItem(open);

  const setZen = (enabled: boolean) => {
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
    if (enabled) growOver(workspaceMain(), go, dockedSidebar());
    else shrinkBack(workspaceMain, go);
  };

  return [!left && (zen ?? isMobile), setZen, left] as const;
};

export const useLeaveZen = (left: boolean) => {
  const navigate = useNavigate();

  useEffect(() => {
    if (!left) return;

    void navigate({
      to: '.',
      search: (previous) => ({ ...previous, zen: undefined }),
      replace: true,
    });
  }, [left, navigate]);
};

export const useTerminalLayout = () => {
  const { terminal } = useWorkspaceSearch();
  const navigate = useNavigate();
  const split = usePaneWindow((state) => Boolean(state.split) && !state.away);
  const dock = usePaneWindow((state) => state.split?.dock);

  const setTerminal = (next: DashboardSearch['terminal']) => {
    if (split) {
      paneWindow.setState((state) => ({ split: state.split && { ...state.split, dock: next } }));

      return;
    }

    void navigate({
      to: '.',
      search: (previous: DashboardSearch) => ({ ...previous, terminal: next }),
      resetScroll: false,
    });
  };

  return [split ? dock : terminal, setTerminal] as const;
};
