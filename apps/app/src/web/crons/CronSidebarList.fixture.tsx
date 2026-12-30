import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet, useRouterState } from '@tanstack/react-router';
import type { AnyRootRoute } from '@tanstack/react-router';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { DashboardSearchSchema } from '~/web/router/search';
import { useSelectedTicket } from '~/web/router/workspace-state';
import { Sidebar } from '~/web/shell/Sidebar';
import { openPage } from '~/web/testing/page.fixture';
import { seedAgentNeeds } from '~/web/tickets/needs-seed.fixture';

import { cronFixture, cronSidebarDashboard } from './sidebar-conversations.fixture';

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

export const cronSidebarRoutes = (root: AnyRootRoute) =>
  ['/bot', '/chat/$key', '/work/$key'].map((path) =>
    createRoute({ getParentRoute: () => root, path, component: () => null }),
  );

if (document.getElementById('root')) {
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

  await openPage(root.addChildren(cronSidebarRoutes(root)), { route: '/bot', client });
}
