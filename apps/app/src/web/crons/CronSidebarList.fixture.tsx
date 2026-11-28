import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type AnyRootRoute,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useRouterState,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import type { Dashboard } from '@visor/shared/dashboard';

import { DashboardSearchSchema } from '~/web/router/search';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { Sidebar } from '~/web/shell/Sidebar';
import { seedAgentNeeds } from '~/web/tickets/needs-seed.fixture';

import { cronFixture, cronSidebarDashboard } from './sidebar-conversations.fixture';

/** The cron sidebar's conversations, with three that need you, shown at `density`. */
export const cronSidebarData = (density: 'comfortable' | 'compact'): Dashboard => ({
  ...cronSidebarDashboard,
  crons: [
    cronFixture,
    {
      ...cronFixture,
      id: 'cron-failed-fixture',
      name: 'Nightly cleanup',
      runs: [{ at: '2026-05-01T08:00:00Z', status: 'failed', chat: 'chat-old' }],
    },
  ],
  chats: cronSidebarDashboard.chats?.map((chat) => {
    const summaries: Record<string, string> = {
      'chat-blocked': 'Blocked cron response',
      'chat-answer': 'Finished cron response',
      'chat-unrelated': 'Unrelated chat requiring attention',
    };

    return { ...chat, summary: summaries[chat.key] ?? chat.summary };
  }),
  appearance: { theme: 'one-dark', custom: [], sidebarDensity: density },
});

/** The sidebar beside the path it navigated to. */
export const CronSidebarFixture = ({ data }: { data: Dashboard }) => {
  const [selected, select] = useSelectedTicket();
  const path = useRouterState({ select: (state) => state.location.pathname });

  return (
    <div style={{ display: 'flex', height: '100vh' }}>
      <Sidebar dashboard={data} selected={selected ?? ''} onSelect={select} />
      <main style={{ padding: 24 }}>
        <h1>Bot conversation fixture</h1>
        <output>{path}</output>
        <Outlet />
      </main>
    </div>
  );
};

/** The pages a sidebar row opens. */
export const cronSidebarRoutes = (root: AnyRootRoute) =>
  ['/bot', '/chat/$key', '/projects/$key', '/development/$key'].map((path) =>
    createRoute({ getParentRoute: () => root, path, component: () => null }),
  );

const element = document.getElementById('root');

if (element) {
  const data = cronSidebarData(
    new URLSearchParams(location.search).get('density') === 'compact' ? 'compact' : 'comfortable',
  );

  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

  client.setQueryData(DASHBOARD_KEY, data);
  seedAgentNeeds(client, data);

  const root = createRootRoute({
    validateSearch: DashboardSearchSchema,
    component: () => <CronSidebarFixture data={data} />,
  });

  const router = createRouter({
    routeTree: root.addChildren(cronSidebarRoutes(root)),
    history: createMemoryHistory({ initialEntries: ['/bot'] }),
  });

  await router.load();

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
