import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute } from '@tanstack/react-router';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { SideSheet } from '~/web/dashboard/sheet/SideSheet';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { DashboardSearchSchema } from '~/web/router/search';
import { Sidebar } from '~/web/shell/Sidebar';
import { openPage } from '~/web/testing/page.fixture';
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

await openPage(route.addChildren([createRoute({ getParentRoute: () => route, path: '/code' })]), {
  route: '/code',
  client,
});
