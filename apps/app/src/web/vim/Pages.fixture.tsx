import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { Button } from '@visor/ui/controls';
import { createRoot } from 'react-dom/client';

import { DEMO_JIRA_BOARD } from '@/demo/jira-boards';
import { ProjectsHome } from '@/web/chats/projects/ProjectsHome';
import { CronsView } from '@/web/crons/CronsView';
import { DASHBOARD_KEY } from '@/web/data/query-keys';
import { PullPage } from '@/web/github/PullPage';
import { IssuePage } from '@/web/jira/IssuePage';
import { JiraView } from '@/web/jira/JiraView';
import { JiraSearchSchema } from '@/web/jira/search';
import { setVimMode } from '@/web/keys/vim-preference';
import { Board } from '@/web/local-tasks/Board';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';

import { LeaderKeys } from './LeaderKeys';
import { useVimNavigation } from './useVimNavigation';

setVimMode(true);

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, staleTime: Infinity } },
});

// No crons yet, so the Crons view suggests some.
client.setQueryData(DASHBOARD_KEY, { ...dashboard, crons: [] });
// The demo's Jira answers come from its own board, which settings name.
client.setQueryData(SETTINGS_KEY, {
  ...settingsFixture,
  settings: { ...settingsFixture.settings, jiraBoard: DEMO_JIRA_BOARD },
});

// The app's frame as panes see it: a top bar above the main content, which holds the page, with
// the leader keys beside Vim navigation as the app has them.
const Frame = () => {
  useVimNavigation();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <LeaderKeys />
      <header className="topbar" data-vim-pane data-vim-controls>
        <Button id="topbar-button">Top bar</Button>
      </header>
      <main id="main-content" tabIndex={-1} style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <Outlet />
      </main>
    </div>
  );
};

const root = createRootRoute({ component: Frame });
const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });

const routes = [
  createRoute({
    getParentRoute: () => workspace,
    path: '/jira/',
    validateSearch: JiraSearchSchema,
    component: JiraView,
  }),
  createRoute({ getParentRoute: () => workspace, path: '/jira/$key', component: IssuePage }),
  createRoute({
    getParentRoute: () => workspace,
    path: '/github/$owner/$repo/pull/$number',
    component: PullPage,
  }),
  createRoute({
    getParentRoute: () => workspace,
    path: '/board',
    component: () => (
      <Board dashboard={dashboard} onSelect={(key) => Object.assign(window, { opened: key })} />
    ),
  }),
  createRoute({ getParentRoute: () => workspace, path: '/bot/', component: CronsView }),
  createRoute({
    getParentRoute: () => workspace,
    path: '/projects',
    component: () => (
      <ProjectsHome
        projects={[
          { path: '/work/site', name: 'Site' },
          { path: '/work/app', name: 'App' },
        ]}
        chats={[]}
        onSelect={() => undefined}
      />
    ),
  }),
];

const router = createRouter({
  routeTree: root.addChildren([workspace.addChildren(routes)]),
  history: createMemoryHistory({
    initialEntries: [new URLSearchParams(location.search).get('route') ?? '/jira/'],
  }),
});

Object.assign(window, { pagesRouter: router });

const container = document.getElementById('root');

if (container)
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
