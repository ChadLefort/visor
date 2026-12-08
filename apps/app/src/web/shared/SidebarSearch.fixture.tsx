import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { SideSheet } from '~/web/dashboard/sheet/SideSheet';
import { DashboardSearchSchema } from '~/web/router/search';
import { Sidebar } from '~/web/shell/Sidebar';
import { seedAgentNeeds } from '~/web/tickets/needs-seed.fixture';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const data = {
  ...dashboard,
  tickets: [
    {
      ...generalTicket,
      source: 'jira' as const,
      kind: 'coding' as const,
      key: 'PROJ-5327',
      summary: 'Repair sidebar touch search',
    },
  ],
  chats: [{ ...generalTicket, kind: 'chat' as const, key: 'chat-other', summary: 'Other chat' }],
};

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(DASHBOARD_KEY, data);
seedAgentNeeds(client, data);

const Fixture = () => (
  <div className="app-shell" data-app-shell>
    <SideSheet side="left" title="Conversations" icon={null} availableOnDesktop>
      {() => <Sidebar dashboard={data} selected="" onSelect={() => undefined} />}
    </SideSheet>
  </div>
);

const route = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });

const router = createRouter({
  routeTree: route.addChildren([createRoute({ getParentRoute: () => route, path: '/code' })]),
  history: createMemoryHistory({ initialEntries: ['/code'] }),
});

await router.load();

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
