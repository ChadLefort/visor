import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Ticket } from '@visor/shared/types';
import { createRoot } from 'react-dom/client';

import { activitySnapshot } from '@/web/conversation/activity-data.fixture';
import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY, snapshotKey } from '@/web/data/query-keys';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '@/web/router/search';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';

import { useWorkspace } from './useWorkspace';
import { WorkspaceContent } from './WorkspaceContent';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

// A project's chat with runs to start, open at `?at=`, which `window.changeKind()` turns into staged
// work, as an @workflow mention does, or staged work back into a chat, as the dashboard and
// conversation streams would.
const container = document.getElementById('root');

const PROJECT = '/projects/chambers';
const base = activitySnapshot('waiting', '');

const chat: Ticket = {
  ...base.ticket,
  key: 'chat-split',
  kind: 'chat',
  summary: 'Rework the chamber loader',
  repository: PROJECT,
};

const staged: Ticket = { ...chat, kind: 'coding' };

const listing = (item: Ticket): Dashboard =>
  item.kind === 'chat'
    ? { ...dashboard, chats: [item] }
    : { ...dashboard, tickets: [item], chats: [] };

const snapshotOf = (item: Ticket): ConversationSnapshot => ({
  ...base,
  ticket: item,
  messages: [
    { id: 'ask', role: 'user', text: 'Rework the chamber loader. Split it up.' },
    { id: 'plan', role: 'assistant', text: 'Here is a split into two conversations.' },
  ],
  split: {
    mode: 'chat',
    proposal: {
      lines: [
        { id: 'loader', title: 'Split the loader', brief: 'The loader.' },
        { id: 'tests', title: 'Update the tests', brief: 'The tests.' },
      ],
    },
    runs: [],
  },
});

const FollowItem = () => (
  <main id="main-content" style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
    <WorkspaceContent workspace={useWorkspace()} />
  </main>
);

if (container) {
  const at = new URLSearchParams(location.search).get('at') ?? `/projects/${chat.key}`;
  const first = at.startsWith('/development') ? staged : chat;

  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false, refetchOnWindowFocus: false } },
  });

  const show = (item: Ticket) => {
    client.setQueryData(DASHBOARD_KEY, listing(item));
    client.setQueryData(snapshotKey(item.key), snapshotOf(item));
  };

  show(first);
  client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(modelCatalogKey(chat.key), {
    models: [base.agent.model],
    workspace: { path: null, branch: null },
  });

  const root = createRootRoute();

  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    component: FollowItem,
    validateSearch: DashboardSearchSchema,
  });

  const pages = [
    '/development',
    '/development/$key',
    '/chat',
    '/chat/$key',
    '/projects',
    '/projects/$key',
  ].map((path) => createRoute({ getParentRoute: () => workspace, path }));

  const history = createMemoryHistory({ initialEntries: [at] });

  const router = createRouter({
    routeTree: root.addChildren([workspace.addChildren(pages)]),
    history,
  });

  Object.assign(window, {
    changeKind: () => show(first === chat ? staged : chat),
    fixtureLocation: () => ({ path: router.state.location.pathname, entries: history.length }),
  });

  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
