import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { EditorHostContext } from '@visor/editor/host';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { Run } from '@visor/shared/workflow/orchestration';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { createRoot } from 'react-dom/client';

import { editorHost } from '~/web/code/editor-host';
import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { Workspace } from '~/web/dashboard/Workspace';
import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY, snapshotKey } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { seedAgentNeeds } from '~/web/tickets/needs-seed.fixture';

import { linkedView } from './instances-data.fixture';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

// The whole workspace, sidebar, conversation and Runs panel, on a split with a run here and one on
// Tower, as the server lists them, open at `?at=`. `?split=` picks whose split it is and its run's
// kind, from SPLITS.
const container = document.getElementById('root');
const params = new URLSearchParams(location.search);

/**
 * `chat`: a project chat, which stays a chat while its runs are staged work. `staged`: a chat that
 * took on stages, with a run that's a plain chat. `ticket`: a ticket's split with a staged run.
 * `ticket-chat`: a ticket's split with a run that's a plain chat.
 */
const OPEN_RUN_SPLITS = {
  chat: { orchestrator: 'chat-5b0d6f1e-2c3a-4d8e-9f10-1a2b3c4d5e6f', chat: true, runChat: false },
  staged: { orchestrator: 'chat-5b0d6f1e-2c3a-4d8e-9f10-1a2b3c4d5e6f', chat: false, runChat: true },
  ticket: { orchestrator: 'TEST-512', chat: false, runChat: false },
  'ticket-chat': { orchestrator: 'TEST-512', chat: false, runChat: true },
} as const;

const split =
  OPEN_RUN_SPLITS[(params.get('split') ?? 'chat') as keyof typeof OPEN_RUN_SPLITS] ??
  OPEN_RUN_SPLITS.chat;

const base = activitySnapshot('waiting', '');

const ORCHESTRATOR = split.orchestrator;

const RUN = split.runChat
  ? 'chat-6e5d4c3b-2a19-4807-b6f5-e4d3c2b1a090'
  : 'task-6e5d4c3b-2a19-4807-b6f5-e4d3c2b1a090';

const orchestrator: Ticket = {
  ...base.ticket,
  key: ORCHESTRATOR,
  source: ORCHESTRATOR.startsWith('TEST-') ? 'jira' : 'local',
  kind: split.chat ? 'chat' : 'coding',
  summary: 'Split this into two separate notes',
  repository: '/fixture/chambers',
  status: 'waiting',
  unseenCompletion: true,
  ...(split.chat ? {} : { lane: 'split' as const }),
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
  kind: split.runChat ? 'chat' : 'coding',
  summary: 'Goal: test split runs across instances',
  repository: '/fixture/chambers',
  status: split.runChat ? 'waiting' : 'completed',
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

const listed: Dashboard = {
  ...dashboard,
  tickets: [orchestrator, run].filter((item) => item.kind !== 'chat'),
  chats: [orchestrator, run].filter((item) => item.kind === 'chat'),
};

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
  seedAgentNeeds(client, listed);
  client.setQueryData(
    snapshotKey(ORCHESTRATOR),
    snapshotOf(orchestrator, { mode: split.chat ? 'chat' : 'orchestrator', runs }),
  );
  client.setQueryData(snapshotKey(RUN), snapshotOf(run));
  client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(['link'], linkedView);
  client.setQueryData(['instances', 'now'], []);

  for (const key of [ORCHESTRATOR, RUN]) {
    client.setQueryData(modelCatalogKey(key), {
      models: [base.agent.model],
      workspace: { path: null, branch: null },
    });
  }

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

  // Every page the router set out for, so a test sees a press go once and nowhere after.
  const visited: string[] = [];

  router.subscribe('onBeforeNavigate', ({ toLocation }) => visited.push(toLocation.pathname));
  Object.assign(window, { fixturePath: () => router.state.location.pathname, visited });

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
