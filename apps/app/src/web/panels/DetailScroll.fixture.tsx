import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';
import { EditorView } from '@codemirror/view';
import { getCM } from '@replit/codemirror-vim';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { PullPage } from '~/web/github/PullPage';
import { IssuePage } from '~/web/jira/IssuePage';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { DashboardSearchSchema } from '~/web/router/search';
import { sidebarRouteDashboard } from '~/web/shell/sidebar-routes-data.fixture';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const params = new URLSearchParams(location.search);

setVimMode(params.has('vim'));

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } },
});

client.setQueryData(DASHBOARD_KEY, sidebarRouteDashboard);

const Workspace = () => (
  <div className="app-shell" data-app-shell>
    <div className="workspace-main" ref={holdWorkspaceMain}>
      <header className="topbar" data-topbar>
        <Link to="/jira">Jira</Link>
        <Link to="/github">GitHub</Link>
        <input aria-label="Keep my focus" />
      </header>
      <main id="main-content" className="main-content">
        <Outlet />
      </main>
    </div>
  </div>
);

const List = () => (
  <section className="page">
    <h1>Local details</h1>
    <Link to="/jira/$key" params={{ key: 'FIX-1' }}>
      Open issue
    </Link>
    <Link
      to="/github/$owner/$repo/pull/$number"
      params={{ owner: 'fixture', repo: 'scroll', number: '1' }}
    >
      Open pull request
    </Link>
    <div style={{ height: 2400 }} />
  </section>
);

const root = createRootRoute();

const workspace = createRoute({
  getParentRoute: () => root,
  id: '_workspace',
  component: Workspace,
  validateSearch: DashboardSearchSchema,
});

const routes = [
  createRoute({ getParentRoute: () => workspace, path: '/jira', component: List }),
  createRoute({ getParentRoute: () => workspace, path: '/github', component: List }),
  createRoute({ getParentRoute: () => workspace, path: '/jira/$key', component: IssuePage }),
  createRoute({
    getParentRoute: () => workspace,
    path: '/github/$owner/$repo/pull/$number',
    component: PullPage,
  }),
];

const router = createRouter({
  routeTree: root.addChildren([workspace.addChildren(routes)]),
  history: createMemoryHistory({ initialEntries: ['/jira'] }),
  scrollRestoration: true,
  scrollToTopSelectors: ['window', '#main-content'],
  getScrollRestorationKey: (location) => location.pathname,
});

Object.assign(window, {
  detailRouter: router,
  detailClient: client,
  setVimMode,
  commentInserting: () => {
    const element = document.querySelector<HTMLElement>('.feed-composer .cm-editor');
    const view = element && EditorView.findFromDOM(element);

    return Boolean(view && getCM(view)?.state.vim?.insertMode);
  },
});

const container = document.getElementById('root');

if (container) {
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
