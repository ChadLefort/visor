import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Split } from '@visor/shared/orchestration';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY, snapshotKey } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-preference';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { Conversation } from '~/web/conversation/Conversation';
import { dashboard } from '~/web/local-tasks/test-fixtures';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { linkedView, repositoryAnswer } from './instances-data.fixture';

const base = activitySnapshot('waiting', '');

const line = (id: string, title: string) => ({
  id,
  title,
  brief: `${title}, and nothing past it.`,
});

const lines = (full: boolean, on: string | null) =>
  full
    ? Array.from({ length: 12 }, (_, index) =>
        line(`part-${index + 1}`, `Part ${index + 1} of the loader`),
      )
    : [
        line('modules', 'Split the loader into modules'),
        line('fixtures', 'Port the chamber fixtures to the new loader and its cache'),
        { ...line('tests', 'Update the loader tests'), ...(on ? { instance: on } : {}) },
      ];

/**
 * A split the agent proposed, with two runs already under way when `more` is set, as long as a
 * split gets with `full`, and its last part on the linked instance `on`.
 */
const split = (more: boolean, full: boolean, on: string | null): Split => ({
  mode: 'orchestrator',
  proposal: { lines: lines(full, on) },
  runs: more
    ? [
        {
          key: 'chat-cache',
          line: 'cache',
          title: 'Remove the old cache',
          state: 'waiting',
          waiting: 'question',
          stage: 'Implement',
        },
        { key: 'chat-notes', line: 'notes', title: 'Write the notes', state: 'working' },
        {
          key: 'chat-glados',
          line: 'migration',
          title: 'Write the migration notes',
          state: 'working',
          instance: { url: 'https://glados.example.test', name: 'GLaDOS', key: 'chat-there' },
          note: "GLaDOS didn't answer the last look.",
        },
      ]
    : [],
});

const PROJECT = '/projects/chambers';

const snapshotFor = (more: boolean, full: boolean, on: string | null): ConversationSnapshot => ({
  ...base,
  ticket: { ...base.ticket, kind: 'chat', status: 'waiting', lane: 'split', repository: PROJECT },
  messages: [
    { id: 'ask', role: 'user', text: 'Rework the chamber loader. Split it up.' },
    { id: 'plan', role: 'assistant', text: 'Here is a split into three conversations.' },
  ],
  split: split(more, full, on),
});

const OrchestratorFixture = ({ snapshot }: { snapshot: ConversationSnapshot }) => {
  useVimNavigation();

  return (
    <main id="main-content" style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <Conversation snapshot={snapshot} />
    </main>
  );
};

const root = document.getElementById('root');

if (root) {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
  const search = new URLSearchParams(location.search);
  const snapshot = snapshotFor(search.has('more'), search.has('full'), search.get('on'));

  client.setQueryData(DASHBOARD_KEY, dashboard);
  client.setQueryData(snapshotKey(snapshot.ticket.key), snapshot);
  client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(modelCatalogKey(snapshot.ticket.key), {
    models: [base.agent.model],
    workspace: { path: null, branch: null },
  });
  setVimMode(search.has('vim'));

  // `linked` has the owner's other instances, and what each has of the project.
  if (search.has('linked')) {
    client.setQueryData(['link'], linkedView);
    client.setQueryData(['link', 'repository', PROJECT], repositoryAnswer);
  }

  const router = createRouter({
    routeTree: createRootRoute({
      validateSearch: DashboardSearchSchema,
      component: () => <OrchestratorFixture snapshot={snapshot} />,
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
