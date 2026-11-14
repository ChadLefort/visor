import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type AnyRootRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useLocation,
} from '@tanstack/react-router';
import type { CSSProperties, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { CodeViewSearchSchema } from '@visor/editor/browser/search';
import { EditorHostContext } from '@visor/editor/host';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { NavigationSheet } from '@visor/ui/navigation-sheet';
import { themeCss } from '@visor/ui/themes/css';
import { useIsMobile } from '@visor/ui/useIsMobile';

import { CodeRoute } from '@/web/code/CodeRoute';
import { editorHost } from '@/web/code/editor-host';
import { BulkActions } from '@/web/conversation-actions/BulkActions';
import { SideSheet } from '@/web/dashboard/sheet/SideSheet';
import { setVimMode } from '@/web/keys/vim-preference';
import { DashboardSearchSchema } from '@/web/router/search';

import { ExpandedNavigationProvider } from './ExpandedNavigation';
import '@/web/dashboard/assets/focus.css';
import '@/web/dashboard/assets/sidebar-resize.css';
import { Toasts } from '@visor/ui/Toasts';

import { useDashboard } from '@/web/data/dashboard';
import { boardIssuesOptions } from '@/web/jira/queries';
import { useDashboardView, useSelectedTicket } from '@/web/router/workspace-state';
import { SETTINGS_KEY } from '@/web/settings/data';
import { deliverySettingsFixture } from '@/web/settings/fixtures.test-utils';
import { useVimNavigation } from '@/web/vim/useVimNavigation';

import { Sidebar } from './Sidebar';
import { seedCodeSidebar } from './sidebar-code-data.fixture';
import {
  sidebarArchived,
  sidebarCalendar,
  sidebarCrowded,
  sidebarCrowdedTicket,
  sidebarHandoffIssues,
  sidebarHandoffPulls,
  sidebarLinkedItems,
  sidebarRouteDashboard,
  sidebarWorkingProjects,
  staleDismissal,
} from './sidebar-routes-data.fixture';

/**
 * The dashboard the page shows, as its search asks: `empty`, `many`, `archived`, `calendar`, `stale`,
 * `working`, `crowded`.
 */
const sidebarRoutesData = (params: URLSearchParams) => {
  const empty = params.has('empty');

  const tickets = params.has('many')
    ? Array.from({ length: 30 }, (_, index) => ({
        ...sidebarRouteDashboard.tickets[0],
        key: `local-approval-${index}`,
        summary: `Approval ${index + 1}`,
      }))
    : sidebarRouteDashboard.tickets;

  const working = params.has('working') ? sidebarWorkingProjects.chats : [];
  const crowded = params.has('crowded');

  return {
    ...sidebarRouteDashboard,
    tickets: empty ? [] : [...(crowded ? [sidebarCrowdedTicket] : []), ...tickets],
    chats: empty
      ? []
      : [
          ...(sidebarRouteDashboard.chats ?? []),
          ...working,
          ...(crowded ? sidebarCrowded.chats : []),
        ],
    archivedCount: empty ? 0 : sidebarArchived(params).length,
    ...(params.has('working') ? { projects: sidebarWorkingProjects.projects } : {}),
    ...(crowded ? { projects: sidebarCrowded.projects, pins: sidebarCrowded.pins } : {}),
    ...(params.has('calendar') ? sidebarCalendar(Date.now()) : {}),
    ...(params.has('stale') ? { needDismissals: [staleDismissal] } : {}),
  };
};

/** A query client already holding what the sidebar shows for `params`, which it never refetches. */
export const sidebarRoutesClient = (params: URLSearchParams) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: Infinity },
    },
  });

  client.setQueryData(DASHBOARD_KEY, sidebarRoutesData(params));
  client.setQueryData(['instances', 'now'], params.has('empty') ? [] : sidebarLinkedItems);
  client.setQueryData(
    [...boardIssuesOptions().queryKey],
    params.has('handoffs')
      ? sidebarHandoffIssues
      : [{ key: 'PROJ-1', summary: 'Assigned Jira fixture', status: 'In Progress', mine: true }],
  );

  if (params.has('handoffs')) {
    client.setQueryData(['github', 'pulls'], sidebarHandoffPulls);
    client.setQueryData(SETTINGS_KEY, deliverySettingsFixture);
  }

  seedCodeSidebar(client, params.get('codeState'));

  return client;
};

const TicketsSheet = () => {
  const dashboard = useDashboard();
  const [selected, select] = useSelectedTicket();

  return (
    <SideSheet side="left" title="Navigation" icon={<span>Tickets</span>} availableOnDesktop>
      {(close) => (
        <Sidebar
          dashboard={dashboard.data}
          selected={selected ?? ''}
          onSelect={(key) => {
            select(key);
            close();
          }}
          onNavigate={close}
        />
      )}
    </SideSheet>
  );
};

const Workspace = ({ focus }: { focus: boolean }) => {
  const dashboard = useDashboard();
  const [selected, select] = useSelectedTicket();
  const path = useLocation({ select: (location) => location.pathname });
  const [view] = useDashboardView();
  const mobile = useIsMobile();

  useVimNavigation();

  return (
    <ExpandedNavigationProvider enabled={!mobile} rail={!mobile}>
      <BulkActions>
        <div
          className={`app-shell${view === 'code' ? ' code-mode' : ''}${focus && view !== 'code' ? ' zen-mode' : ''}`}
          style={{ '--navigation-width': '360px' } as CSSProperties}
          data-app-shell
        >
          <div className="desktop-ticket-sidebar">
            <Sidebar
              dashboard={dashboard.data}
              selected={selected ?? dashboard.data?.tickets[0]?.key ?? ''}
              onSelect={select}
            />
          </div>
          <div className="workspace-main">
            <header className="topbar" data-topbar>
              <TicketsSheet />
            </header>
            <main className="main-content">
              <NavigationSheet.Provider value={<TicketsSheet />}>
                <Outlet />
              </NavigationSheet.Provider>
            </main>
          </div>
          <output style={{ position: 'fixed', right: 0, bottom: 0 }}>{path}</output>
        </div>
      </BulkActions>
    </ExpandedNavigationProvider>
  );
};

/** The workspace with the sidebar, its pages and Code; `focus` puts it in zen mode. */
export const sidebarRoutesTree = (root: AnyRootRoute, focus = false) => {
  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    component: () => <Workspace focus={focus} />,
    validateSearch: DashboardSearchSchema,
  });

  const routes = [
    '/',
    '/development',
    '/development/$key',
    '/chat',
    '/chat/$key',
    '/projects',
    '/projects/$key',
    '/jira',
    '/jira/$key',
    '/board',
    '/todos',
    '/calendar',
    '/github',
    '/github/$owner/$repo/pull/$number',
    '/bot',
    '/usage',
  ].map((path) => createRoute({ getParentRoute: () => workspace, path }));

  const code = createRoute({
    getParentRoute: () => workspace,
    path: '/code',
    validateSearch: CodeViewSearchSchema,
    component: CodeRoute,
  });

  return [workspace.addChildren([...routes, code])];
};

/** What the page puts around the router beside the query client. */
export const SidebarRoutesProviders = ({ children }: { children: ReactNode }) => (
  <EditorHostContext value={editorHost}>
    <ContextMenuProvider>
      {children}
      <Toasts />
    </ContextMenuProvider>
  </EditorHostContext>
);

const container = document.getElementById('root');

if (container) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  const params = new URLSearchParams(location.search);

  setVimMode(params.has('vim'));

  const theme = BUILT_IN_THEMES.find((item) => item.scheme === params.get('theme'));

  if (theme) {
    const style = document.createElement('style');

    style.textContent = themeCss(theme);
    document.head.append(style);
  }

  const root = createRootRoute();

  const router = createRouter({
    routeTree: root.addChildren(sidebarRoutesTree(root, params.has('focus'))),
    history: createMemoryHistory({ initialEntries: ['/development'] }),
  });

  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={sidebarRoutesClient(params)}>
        <SidebarRoutesProviders>
          <RouterProvider router={router} />
        </SidebarRoutesProviders>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
