import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { EditorHostContext } from '@visor/editor/host';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Dashboard } from '@visor/shared/dashboard';
import type { Run } from '@visor/shared/orchestration';
import type { Ticket } from '@visor/shared/types';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { createRoot } from 'react-dom/client';

import { editorHost } from '@/web/code/editor-host';
import { activitySnapshot } from '@/web/conversation/activity-data.fixture';
import { Workspace } from '@/web/dashboard/Workspace';
import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY, snapshotKey } from '@/web/data/query-keys';
import { dashboard } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '@/web/router/search';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';

import { linkedView } from './instances-data.fixture';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

// The whole workspace, sidebar, conversation and Runs panel, on a split with a staged run here and
// one on Tower, as the server lists them, open at `?at=`. `?kind=ticket` makes it a ticket's split,
// else a project chat's, which stays a chat while its runs are staged work.
const container = document.getElementById('root');
const params = new URLSearchParams(location.search);
const ticketSplit = params.get('kind') === 'ticket';

const base = activitySnapshot('waiting', '');

const ORCHESTRATOR = ticketSplit ? 'TEST-512' : 'chat-5b0d6f1e-2c3a-4d8e-9f10-1a2b3c4d5e6f';
const RUN = 'task-6e5d4c3b-2a19-4807-b6f5-e4d3c2b1a090';

const orchestrator: Ticket = {
  ...base.ticket,
  key: ORCHESTRATOR,
  source: ticketSplit ? 'jira' : 'local',
  kind: ticketSplit ? 'coding' : 'chat',
  summary: 'Split this into two separate notes',
  repository: '/fixture/chambers',
  status: 'waiting',
  unseenCompletion: true,
  ...(ticketSplit ? { lane: 'split' as const } : {}),
  runs: [
    {
      key: 'chat-0c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5',
      title: 'Note from Tower',
      state: 'handed-back',
      provider: 'openai',
      instance: {
        url: 'https://tower.example.test',
        name: 'Tower',
        key: 'chat-9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d',
        path: '/projects/chat-9a8b7c6d-5e4f-4a3b-9c2d-1e0f9a8b7c6d',
      },
    },
  ],
};

const run: Ticket = {
  ...base.ticket,
  key: RUN,
  kind: 'coding',
  summary: 'Goal: test split runs across instances',
  repository: '/fixture/chambers',
  status: 'completed',
  provider: 'anthropic',
  runOf: { key: ORCHESTRATOR, summary: orchestrator.summary, state: 'handed-back' },
  createdAt: '2026-01-01T00:04:00.000Z',
};

const runs: Run[] = [
  { key: RUN, line: 'here', title: 'Note from this Mac', state: 'handed-back' },
  {
    key: 'chat-0c1d2e3f-4a5b-4c6d-8e7f-8091a2b3c4d5',
    line: 'tower',
    title: 'Note from Tower',
    state: 'handed-back',
    instance: { url: 'https://tower.example.test', name: 'Tower' },
  },
];

const listed: Dashboard = ticketSplit
  ? { ...dashboard, tickets: [orchestrator, run], chats: [] }
  : { ...dashboard, tickets: [run], chats: [orchestrator] };

const snapshotOf = (item: Ticket, split?: ConversationSnapshot['split']): ConversationSnapshot => ({
  ...base,
  ticket: item,
  messages: [
    { id: 'ask', role: 'user', text: `Open ${item.summary}.` },
    { id: 'reply', role: 'assistant', text: `This is ${item.summary}.` },
  ],
  ...(split ? { split } : {}),
});

if (container) {
  const at = params.get('at') ?? '/projects';

  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false, refetchOnWindowFocus: false } },
  });

  client.setQueryData(DASHBOARD_KEY, listed);
  client.setQueryData(
    snapshotKey(ORCHESTRATOR),
    snapshotOf(orchestrator, { mode: ticketSplit ? 'orchestrator' : 'chat', runs }),
  );
  client.setQueryData(snapshotKey(RUN), snapshotOf(run));
  client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(['link'], linkedView);
  client.setQueryData(['instances', 'now'], []);

  for (const key of [ORCHESTRATOR, RUN])
    client.setQueryData(modelCatalogKey(key), {
      models: [base.agent.model],
      workspace: { path: null, branch: null },
    });

  const root = createRootRoute();

  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    component: () => <Workspace canLogout={false} />,
    validateSearch: DashboardSearchSchema,
  });

  const pages = [
    '/',
    '/development',
    '/development/$key',
    '/chat',
    '/chat/$key',
    '/projects',
    '/projects/$key',
  ].map((path) => createRoute({ getParentRoute: () => workspace, path }));

  const router = createRouter({
    routeTree: root.addChildren([workspace.addChildren(pages)]),
    history: createMemoryHistory({ initialEntries: [at] }),
  });

  Object.assign(window, { fixturePath: () => router.state.location.pathname });

  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <EditorHostContext value={editorHost}>
          <ContextMenuProvider>
            <RouterProvider router={router} />
          </ContextMenuProvider>
        </EditorHostContext>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
