import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import {
  type ProviderUsageSnapshot,
  providerUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import type { ModelOption } from '@visor/shared/types';
import { runCommand } from '@visor/ui/commands/registry';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY } from '~/web/data/query-keys';
import { boardIssuesOptions } from '~/web/jira/queries';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';
import '~/web/assets/styles/desktop-frame.css';
import '~/web/shared/layout/assets/scrollbars.css';
import { App } from '~/web/dashboard/App';
import { dashboard, generalTicket } from '~/web/local-tasks/test-fixtures';
import { worktreesOptions } from '~/web/repositories/worktrees';
import { DashboardSearchSchema } from '~/web/router/search';
import { chatAgentOptions } from '~/web/runs/model/queries';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { useVisualViewport } from '~/web/shared/layout/useVisualViewport';
import { todo } from '~/web/todos/todo.fixture';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

// The folder chooser's suggestions ask the test's backend as the owner types.
client.setQueryDefaults(['folders'], { enabled: true });

const params = new URLSearchParams(location.search);

const model: ModelOption = {
  provider: 'fixture',
  id: 'fixture-model',
  name: 'Claude Opus 5.5',
  thinkingLevels: ['off', 'medium', 'high'],
  contextWindow: 200000,
};

client.setQueryData(SESSION_KEY, {
  authenticated: true,
  requiresAuth: true,
  owner: { id: 'owner', username: 'owner', name: 'Chell' },
});
client.setQueryData(SETTINGS_KEY, settingsFixture);
client.setQueryData(DASHBOARD_KEY, {
  ...dashboard,
  tickets: params.has('next') ? [generalTicket, { ...generalTicket, key: 'second-ticket' }] : [],
  projects: [{ name: 'Example project', path: '/tmp/example-project' }],
  // A todo a chat can start from, whose title the composer shows.
  todos: [{ ...todo, title: 'Plan the release' }],
});

const usage: ProviderUsageSnapshot = providerUsageSnapshot({
  state: 'ready',
  providerId: 'anthropic',
  family: 'anthropic',
  label: 'Provider account limits',
  observedAt: '2026-10-16T12:00:00.000Z',
  cacheAgeMs: 0,
  stale: false,
  account: {
    label: 'Anthropic',
    credentialSource: 'pi-oauth',
    status: 'success',
    observedAt: '2026-10-16T12:00:00.000Z',
    cacheAgeMs: 0,
    stale: false,
    limits: [
      {
        label: 'Five-hour window',
        kind: 'window',
        percentage: 3,
        percentageMeaning: 'used',
        resetLabel: null,
        resetAt: null,
      },
      {
        label: 'Weekly window',
        kind: 'window',
        percentage: 100,
        percentageMeaning: 'used',
        resetLabel: null,
        resetAt: null,
      },
    ],
  },
});

const unavailableUsage: ProviderUsageSnapshot = providerUsageSnapshot({
  state: 'unavailable',
  providerId: model.provider,
  family: null,
  label: 'Provider account limits',
  observedAt: null,
  cacheAgeMs: null,
  stale: false,
  account: null,
});

// The models and the default's limits, which `agent-held` leaves unread until the test calls
// `releaseAgent`, to see the status line while they load.
const readAgent = () => {
  client.setQueryData(modelCatalogKey('available'), {
    models: [
      model,
      { ...model, id: 'second-model', name: 'Second fixture model' },
      ...Array.from({ length: 178 }, (_, index) => ({
        ...model,
        provider: index % 2 ? 'fixture-alternate' : 'fixture',
        id: `catalog-model-${index}`,
        name: `Catalog fixture model ${index}`,
      })),
    ],
  });
  client.setQueryData(chatAgentOptions().queryKey, {
    settings: { provider: model.provider, modelId: model.id, thinkingLevel: 'medium' },
    usage: params.has('usage') ? usage : unavailableUsage,
  });
};

if (params.has('agent-held')) Object.assign(window, { releaseAgent: readAgent });
else readAgent();

// The project's worktrees and the board, which the Where menu shows; GitHub answers through the
// fake backend.
if (params.has('in-project')) {
  client.setQueryData(worktreesOptions('/tmp/example-project').queryKey, [
    {
      path: '/tmp/example-project.worktrees/PROJ-5334',
      branch: 'PROJ-5334-settings-update',
      ticket: 'PROJ-5334',
      usedAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
    },
    {
      path: '/tmp/example-project.worktrees/PROJ-5011',
      branch: 'PROJ-5011-drizzle-seeds',
      ticket: 'PROJ-5011',
      usedAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
    },
  ]);
  client.setQueryData(boardIssuesOptions().queryKey, [
    {
      key: 'PROJ-5334',
      summary: 'Settings page update',
      status: 'In Review',
      statusCategory: 'indeterminate',
      type: 'Story',
      priority: 'Medium',
      updated: '2026-11-10T10:00:00.000Z',
      mine: true,
    },
    {
      key: 'PROJ-5011',
      summary: 'Drizzle seeds',
      status: 'In Progress',
      statusCategory: 'indeterminate',
      type: 'Story',
      priority: 'Medium',
      updated: '2026-11-10T10:00:00.000Z',
      mine: true,
    },
  ]);
}

// A test runs a command as a shortcut or the palette would, like focusing the composer.
Object.assign(window, { runCommand });

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
document.head.append(viewport);

const Fixture = () => {
  useVisualViewport();

  return <App />;
};

const root = createRootRoute();

const workspace = createRoute({
  getParentRoute: () => root,
  id: '_workspace',
  component: Fixture,
  validateSearch: DashboardSearchSchema,
});

const route = createRoute({ getParentRoute: () => workspace, path: '/chat' });
const projects = createRoute({ getParentRoute: () => workspace, path: '/projects' });

const search = new URLSearchParams();

if (params.has('project') || params.has('in-project'))
  search.set('project', '/tmp/example-project');

if (params.has('link')) search.set('link', params.get('link') ?? '');

const router = createRouter({
  routeTree: root.addChildren([workspace.addChildren([route, projects])]),
  history: createMemoryHistory({
    // A project's own new chat, rather than Chat's with the project picked.
    initialEntries: [`${params.has('in-project') ? '/projects' : '/chat'}?${search}`],
  }),
});

await router.load();

const element = document.getElementById('root');

if (element)
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
