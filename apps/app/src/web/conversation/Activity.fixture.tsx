import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, modelCatalogKey } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { Button } from 'react-aria-components';

import { ChatItem } from '~/web/chats/ChatItem';
import { ConversationList } from '~/web/conversation-list/ConversationList';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { TicketItem } from '~/web/tickets/TicketItem';
import '~/web/shell/assets/sidebar.css';

import { activityScenarios, activitySnapshot } from './activity-data.fixture';
import type { ActivityScenario } from './activity-data.fixture';
import { Conversation } from './Conversation';

const initial = activitySnapshot('thinking', new Date(Date.now() - 2000).toISOString());

export const seedActivity = (client: QueryClient) => {
  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(modelCatalogKey(initial.ticket.key), {
    models: [initial.agent.model],
    workspace: { path: null, branch: null },
  });
};

export const ActivityFixture = () => {
  const [scenario, setScenario] = useState<ActivityScenario>('thinking');
  const snapshot = activitySnapshot(scenario, initial.responseActivity?.since ?? '');

  const chat = {
    ...snapshot.ticket,
    kind: 'chat' as const,
    key: 'activity-chat',
    summary: 'Chat review',
  };

  return (
    <main style={{ padding: 24 }}>
      <nav aria-label="Activity scenarios" style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
        {activityScenarios.map((value) => (
          <Button className="button" key={value} onPress={() => setScenario(value)}>
            {value}
          </Button>
        ))}
      </nav>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 24, marginTop: 24 }}>
        <aside
          className="sidebar"
          data-cards="compact"
          style={{
            width: 360,
            maxWidth: '100%',
            padding: 16,
            height: 'auto',
            flexDirection: 'column',
          }}
        >
          <h2>{snapshot.ticket.status === 'running' ? 'Working' : 'Conversations'}</h2>
          <div className="sidebar-content">
            <ConversationList
              className="ticket-list"
              aria-label="Fixture conversations"
              selected={snapshot.ticket.key}
            >
              <TicketItem ticket={snapshot.ticket} selected onSelect={() => {}} />
              <ChatItem chat={chat} selected={false} onSelect={() => {}} />
            </ConversationList>
          </div>
        </aside>
        <div style={{ width: 700, maxWidth: '100%', height: 500 }}>
          <Conversation snapshot={snapshot} controls={null} />
        </div>
      </div>
    </main>
  );
};

const root = document.getElementById('root');

if (root) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

  client.setQueryData(DASHBOARD_KEY, dashboard);
  seedActivity(client);

  const router = createRouter({
    routeTree: createRootRoute({
      validateSearch: DashboardSearchSchema,
      component: ActivityFixture,
    }),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
