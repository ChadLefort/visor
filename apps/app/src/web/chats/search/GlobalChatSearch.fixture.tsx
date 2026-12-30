import { QueryClient } from '@tanstack/react-query';
import {
  createRootRoute,
  createRoute,
  Outlet,
  useNavigate,
  useRouterState,
} from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/chats/ticket';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { isViewId } from '@visor/shared/navigation/views';
import { Button } from 'react-aria-components';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { DashboardSearchSchema } from '~/web/router/search';
import { openPage } from '~/web/testing/page.fixture';

import { GlobalChatResults } from './GlobalChatResults';
import { GlobalChatSearch } from './GlobalChatSearch';
import { useGlobalChatSearch } from './useGlobalChatSearch';

const chats: Ticket[] = [
  { ...generalTicket, kind: 'chat', key: 'chat-home', summary: 'Shared general chat' },
  {
    ...generalTicket,
    kind: 'chat',
    key: 'chat-a',
    summary: 'Shared alpha chat',
    repository: '/alpha',
    status: 'running',
  },
  {
    ...generalTicket,
    kind: 'chat',
    key: 'chat-b',
    summary: 'Shared beta chat',
    origin: 'cron',
  },
];

const data = {
  ...dashboard,
  tickets: [
    {
      ...generalTicket,
      source: 'jira' as const,
      kind: 'coding' as const,
      key: 'PROJ-99',
      summary: 'Shared Jira ticket',
    },
  ],
  chats,
  projects: [{ path: '/alpha', name: 'Alpha' }],
};

const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

client.setQueryData(DASHBOARD_KEY, data);

const Fixture = () => {
  const navigate = useNavigate();
  const path = useRouterState({ select: (state) => state.location.pathname });
  const view = path.slice(1);
  const search = useGlobalChatSearch(data, isViewId(view) ? view : 'chat');

  return (
    <aside className="sidebar">
      <nav aria-label="Workspace views">
        <Button onPress={() => void navigate({ to: '/chat' })}>Chat view</Button>
        <Button onPress={() => void navigate({ to: '/work' })}>Work view</Button>
        <Button onPress={() => void navigate({ to: '/code' })}>Code view</Button>
        <Button onPress={() => void navigate({ to: '/usage' })}>Usage</Button>
      </nav>
      <output>{path}</output>
      <GlobalChatSearch key={search.scope} search={search} />
      <GlobalChatResults
        search={search}
        selected=""
        onSelect={(key) => {
          document.body.dataset.selected = key;
        }}
      />
      {!search.active && <p>Normal view lists</p>}
      <Outlet />
    </aside>
  );
};

const root = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });

const routes = ['/chat', '/work', '/code', '/usage'].map((path) =>
  createRoute({ getParentRoute: () => root, path, component: () => null }),
);

await openPage(root.addChildren(routes), { route: '/code', client });
