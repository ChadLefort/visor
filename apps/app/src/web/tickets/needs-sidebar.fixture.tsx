import { QueryClient } from '@tanstack/react-query';
import { type AnyRootRoute, createRoute } from '@tanstack/react-router';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Toasts } from '@visor/ui/Toasts';

import { archivedBackend, manyArchivedChats } from '~/web/archive/archived-backend.fixture';
import { BulkActions } from '~/web/conversation-actions/BulkActions';
import { useDashboard } from '~/web/data/dashboard';
import { boardIssuesOptions } from '~/web/jira/queries';
import { DashboardSearchSchema } from '~/web/router/search';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { SETTINGS_KEY } from '~/web/settings/data';
import { deliverySettingsFixture } from '~/web/settings/fixtures.test-utils';
import { ExpandedNavigationProvider } from '~/web/shell/ExpandedNavigation';
import { Sidebar } from '~/web/shell/Sidebar';
import {
  sidebarArchivedChat,
  sidebarCalendar,
  sidebarHandoffIssues,
  sidebarHandoffPulls,
  sidebarLinkedItems,
  sidebarRouteDashboard,
  staleDismissal,
} from '~/web/shell/sidebar-routes-data.fixture';
import { holdDockedSidebar } from '~/web/shell/workspace-elements';
import { needsLanded, renderWebComponent } from '~/web/testing/render.fixture';
import { answerNeeds, cachedNeedsSources } from '~/web/tickets/needs-backend.fixture';
import { todo } from '~/web/todos/todo.fixture';

type Options = {
  archived?: boolean;
  /** This many archived chats instead, for Show more. */
  manyArchived?: number;
  /** Show more's reads fail while this says so. */
  moreFails?: () => boolean;
  calendar?: boolean;
  /** A dismissal of a PR that has since gone. */
  stale?: boolean;
  dismissFails?: boolean;
  /** A second overdue todo with the first one's title, so two rows read the same. */
  twinTodos?: boolean;
  /** Removing a dismissal fails, as Undo does when the server is away. */
  undoFails?: boolean;
  /** Reads of the dashboard never answer, so only a write's own answer can change the page. */
  holdReads?: boolean;
  /** A muted todo the dashboard doesn't carry: done long ago, or deleted. */
  mutedTodo?: 'done' | 'deleted';
};

/** A todo muted in Needs you a while ago, which the dashboard no longer carries. */
export const mutedTodo = {
  ...todo,
  id: 'todo-99999999-9999-4999-8999-999999999999',
  completedAt: '2026-01-02T00:00:00.000Z',
};

const todoMute = {
  key: `mute:todo:${mutedTodo.id}`,
  mode: 'mute' as const,
  subject: `todo:${mutedTodo.id}`,
  kind: 'todo',
  label: 'Todo',
  title: mutedTodo.title,
  action: 'Due',
  at: new Date(Date.now() - 2 * 60 * 60_000).toISOString(),
};

// The overdue todo twice, so two rows read the same.
const calendar = ({ twinTodos }: Options) => {
  const fixture = sidebarCalendar(Date.now());
  const [todo] = fixture.todos ?? [];

  if (!twinTodos || !todo) return fixture;

  return {
    ...fixture,
    todos: [todo, { ...todo, id: 'todo-87654321-4321-4321-8321-cba987654321' }],
  };
};

const Workspace = () => {
  const dashboard = useDashboard();
  const [selected, select] = useSelectedTicket();

  return (
    <ExpandedNavigationProvider enabled rail>
      <BulkActions>
        <div className="app-shell" data-app-shell>
          <div className="desktop-ticket-sidebar" ref={holdDockedSidebar}>
            <Sidebar
              dashboard={dashboard.data}
              selected={selected ?? dashboard.data?.tickets[0]?.key ?? ''}
              onSelect={select}
            />
          </div>
        </div>
      </BulkActions>
    </ExpandedNavigationProvider>
  );
};

const routes = (root: AnyRootRoute) =>
  ['/development', '/development/$key', '/chat', '/chat/$key', '/projects/$key', '/calendar'].map(
    (path) => createRoute({ getParentRoute: () => root, path, component: () => null }),
  );

/**
 * The desktop sidebar with the handoff sources, as `SidebarRoutes.fixture.tsx` shows it in Chrome,
 * with a backend that keeps dismissals and records archive requests.
 */
export const renderNeedsSidebar = async (options: Options = {}) => {
  const archivedChats = options.manyArchived
    ? manyArchivedChats(sidebarArchivedChat, options.manyArchived)
    : options.archived
      ? [sidebarArchivedChat]
      : [];

  const archived = archivedBackend(archivedChats, {
    open: sidebarRouteDashboard.chats,
    moreFails: options.moreFails,
  });

  const snoozeRequests: unknown[] = [];
  let dismissals: Record<string, unknown>[] = [
    ...(options.stale ? [staleDismissal] : []),
    ...(options.mutedTodo ? [todoMute] : []),
  ];
  const dismissalRequests: { add?: { key: string }[]; remove?: string[] }[] = [];

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });

  queryClient.setQueryData(['instances', 'now'], sidebarLinkedItems);
  queryClient.setQueryData([...boardIssuesOptions().queryKey], sidebarHandoffIssues);
  queryClient.setQueryData(['github', 'pulls'], sidebarHandoffPulls);
  // A board with QA lanes, so the merge and QA handoffs show.
  queryClient.setQueryData(SETTINGS_KEY, deliverySettingsFixture);

  const handleRequest = async (request: Request) => {
    const path = new URL(request.url).pathname;

    if (request.method === 'POST' && path === '/api/needs/dismissals') {
      const body = (await request.json()) as { add?: { key: string }[]; remove?: string[] };
      const { add = [], remove = [] } = body;

      dismissalRequests.push(body);

      if (options.dismissFails)
        return Response.json({ error: "Couldn't save the dismissal." }, { status: 500 });

      if (options.undoFails && remove.length)
        return Response.json({ error: 'The server is away.' }, { status: 503 });

      const at = new Date().toISOString();
      const changed = new Set([...remove, ...add.map((item) => item.key)]);

      dismissals = [
        ...add.map((item) => ({ ...item, at })),
        ...dismissals.filter((item) => !changed.has(String(item.key))),
      ];

      return Response.json(dismissals);
    }

    const archive = archived.handle(request);

    if (archive) return archive;

    if (request.method === 'POST' && path === '/api/conversations/snooze') {
      const body = (await request.json()) as { key: string; until?: string };

      snoozeRequests.push(body);

      return Response.json(
        body.until ? { key: body.key, snoozedUntil: body.until } : { key: body.key },
      );
    }

    if (path === '/api/todos/lookup')
      return Response.json({ items: options.mutedTodo === 'done' ? [mutedTodo] : [] });

    if (options.holdReads && path === '/api/dashboard') return new Promise<Response>(() => {});

    const needs = await answerNeeds(request, () => ({
      ...cachedNeedsSources(queryClient),
      todos: options.mutedTodo === 'done' ? [mutedTodo] : [],
    }));

    if (needs) return needs;

    if (path.startsWith('/api/'))
      return Response.json({ error: 'No live services in this fixture' }, { status: 404 });
  };

  const view = await renderWebComponent(
    <ContextMenuProvider>
      <Workspace />
      <Toasts />
    </ContextMenuProvider>,
    {
      queryClient,
      route: '/development',
      validateSearch: DashboardSearchSchema,
      routes,
      handleRequest,
      dashboard: {
        ...sidebarRouteDashboard,
        archivedCount: archivedChats.length,
        ...(options.calendar ? calendar(options) : {}),
        ...(options.stale || options.mutedTodo
          ? {
              needDismissals: [
                ...(options.stale ? [staleDismissal] : []),
                ...(options.mutedTodo ? [todoMute] : []),
              ],
            }
          : {}),
      },
    },
  );

  await needsLanded(queryClient);

  return {
    ...view,
    archiveRequests: archived.requests,
    snoozeRequests,
    dismissals: () => dismissals,
    dismissalRequests,
  };
};
