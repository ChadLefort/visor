import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet, useLocation } from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';
import { CodeViewSearchSchema } from '@visor/editor/browser/search';
import { EditorHostContext } from '@visor/editor/host';
import { BUILT_IN_THEMES } from '@visor/shared/appearance/themes';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { NavigationSheet } from '@visor/ui/responsive/navigation-sheet';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { themeCss } from '@visor/ui/themes/css';
import type { CSSProperties, ReactNode } from 'react';

import { CodeRoute } from '~/web/code/CodeRoute';
import { editorHost } from '~/web/code/editor-host';
import { BulkActions } from '~/web/conversation-actions/BulkActions';
import { SideSheet } from '~/web/dashboard/sheet/SideSheet';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { linkedView } from '~/web/orchestration/instances-data.fixture';
import { DashboardSearchSchema } from '~/web/router/search';
import { openPage } from '~/web/testing/page.fixture';

import { ExpandedNavigationProvider } from './ExpandedNavigation';
import '~/web/dashboard/assets/focus.css';
import '~/web/dashboard/assets/sidebar-resize.css';
import { Toasts } from '@visor/ui/toasts/Toasts';

import { useDashboard } from '~/web/data/dashboard';
import { boardIssuesOptions } from '~/web/jira/queries';
import { useDashboardView, useSelectedTicket } from '~/web/router/workspace-state';
import { SETTINGS_KEY } from '~/web/settings/data';
import { deliverySettingsFixture } from '~/web/settings/fixtures.test-utils';
import { holdDockedSidebar, holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { Sidebar } from './Sidebar';
import { seedCodeSidebar } from './sidebar-code-data.fixture';
import {
  sidebarHandoffPulls,
  sidebarLinkedItems,
  sidebarRouteIssues,
  sidebarRoutesData,
} from './sidebar-routes-data.fixture';

export const sidebarRoutesClient = (params: URLSearchParams) => {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, retryOnMount: false, refetchOnMount: false, staleTime: Infinity },
    },
  });

  client.setQueryData(DASHBOARD_KEY, sidebarRoutesData(params));
  client.setQueryData(['instances', 'now'], params.has('empty') ? [] : sidebarLinkedItems);

  if (params.has('runs')) client.setQueryData(['link'], linkedView);

  client.setQueryData([...boardIssuesOptions().queryKey], sidebarRouteIssues(params));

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
    <ExpandedNavigationProvider enabled={!mobile}>
      <BulkActions>
        <div
          className={`app-shell${view === 'code' ? ' code-mode' : ''}${focus && view !== 'code' ? ' zen-mode' : ''}`}
          style={{ '--navigation-width': '360px' } as CSSProperties}
          data-app-shell
        >
          <div className="desktop-ticket-sidebar" ref={holdDockedSidebar}>
            <Sidebar
              dashboard={dashboard.data}
              selected={selected ?? dashboard.data?.tickets[0]?.key ?? ''}
              onSelect={select}
            />
          </div>
          <div className="workspace-main" ref={holdWorkspaceMain}>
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

export const sidebarRoutesTree = (root: AnyRootRoute, focus = false) => {
  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    component: () => <Workspace focus={focus} />,
    validateSearch: DashboardSearchSchema,
  });

  const routes = [
    '/',
    '/work',
    '/work/$key',
    '/chat',
    '/chat/$key',
    '/jira',
    '/jira/$key',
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

export const SidebarRoutesProviders = ({ children }: { children: ReactNode }) => (
  <EditorHostContext value={editorHost}>
    <ContextMenuProvider>
      {children}
      <Toasts />
    </ContextMenuProvider>
  </EditorHostContext>
);

if (document.getElementById('root')) {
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

  const root = createRootRoute({
    component: () => (
      <SidebarRoutesProviders>
        <Outlet />
      </SidebarRoutesProviders>
    ),
  });

  await openPage(root.addChildren(sidebarRoutesTree(root, params.has('focus'))), {
    route: '/work',
    client: sidebarRoutesClient(params),
  });
}
