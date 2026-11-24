import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { DEFAULT_APPEARANCE } from '@visor/shared/appearance/themes';
import type { ConversationSnapshot } from '@visor/shared/conversation';
import type { Keybindings } from '@visor/shared/keybindings';
import {
  type ProviderUsageSnapshot,
  providerUsageSnapshot,
} from '@visor/shared/models/provider-usage';
import type { Ticket } from '@visor/shared/types';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { createRoot } from 'react-dom/client';

import { ticketLinksOptions } from '@/web/ci/queries';
import { CommandPalette } from '@/web/commands/CommandPalette';
import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY, snapshotKey } from '@/web/data/query-keys';
import { issueOptions } from '@/web/jira/queries';
import { setVimMode } from '@/web/keys/vim-preference';
import { dashboard, generalTicket } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';
import { App } from '@/web/dashboard/App';
import { DashboardSearchSchema } from '@/web/router/search';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';
import { AppKeys } from '@/web/vim/LeaderKeys';

import { activitySnapshot } from './activity-data.fixture';

// A ticket or a chat opening in the whole app, whose reads stay unanswered until the test calls
// `release`, so it shows its skeleton first; `releaseDashboard` lets the dashboard alone through. `?item=chat` opens the chat; `?near` has the account
// near its limits; `?sides` puts the owner's messages on their own side; `?bare` gives the ticket no
// checklist or agents.
const params = new URLSearchParams(location.search);
const chat = params.get('item') === 'chat';
const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

// With a checkout, its Git reads from the test's backend at once.
if (params.has('worktree')) client.setQueryDefaults(['git'], { enabled: true });

const usage = (percentage: number): ProviderUsageSnapshot =>
  providerUsageSnapshot({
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
          label: 'Weekly window',
          kind: 'window',
          percentage,
          percentageMeaning: 'used',
          resetLabel: null,
          resetAt: null,
        },
      ],
    },
  });

const ticket: Ticket = chat
  ? {
      ...generalTicket,
      key: 'chat-0cfeef94-6c48-474a-b2a3-bbdeebc7d894',
      kind: 'chat',
      summary: 'Plan the release',
    }
  : {
      ...generalTicket,
      key: 'PROJ-12',
      // `?worktree` gives it its checkout, so Git shows its changes and history.
      ...(params.has('worktree') ? { workspace: '/repo/test-chambers.worktrees/PROJ-12' } : {}),
      source: 'jira',
      kind: 'coding',
      summary: 'Make the chamber board readable on phones',
      status: 'approval',
      stage: 'branch',
      stages: DEFAULT_WORKFLOW.stages.map(({ id, name }) => ({ id, name })),
      results: [
        {
          stage: 'research',
          outcome: 'completed',
          summary: 'Read the board.',
          recordedAt: '2026-10-16T12:00:00.000Z',
        },
      ],
    };

const base = activitySnapshot('waiting', '2026-10-16T12:00:00.000Z');

const snapshot: ConversationSnapshot = {
  ...base,
  ticket,
  agent: { ...base.agent, providerUsage: usage(params.has('near') ? 90 : 20) },
  messages: Array.from({ length: 6 }, (_, index) => ({
    id: `message-${index}`,
    role: index % 2 ? 'assistant' : 'user',
    text: `Message ${index}. ${'A line of the conversation. '.repeat(index % 2 ? 12 : 2)}`,
  })),
  ...(chat || params.has('bare')
    ? {}
    : {
        todos: [
          { id: 'read', subject: 'Read the chamber board markup', status: 'completed' },
          { id: 'plan', subject: 'Write the implementation plan', status: 'completed' },
        ],
        agents: [
          {
            id: 'agent',
            stage: 'research',
            role: 'investigator',
            assignment: 'Find every place the chamber grid is styled',
            status: 'reported',
          },
        ],
      }),
};

client.setQueryData(SESSION_KEY, {
  authenticated: true,
  requiresAuth: true,
  owner: { id: 'owner', username: 'owner', name: 'Chell' },
});
client.setQueryData(SETTINGS_KEY, settingsFixture);

// The dashboard alone, which lists the item, while its conversation is still on its way.
const releaseDashboard = () =>
  client.setQueryData(DASHBOARD_KEY, {
    ...dashboard,
    tickets: chat ? [] : [ticket],
    chats: chat ? [ticket] : [],
    appearance: params.has('sides') ? { ...DEFAULT_APPEARANCE, messageSides: true } : undefined,
  });

// Every read the page waits on, answered at once.
const release = () => {
  releaseDashboard();
  client.setQueryData(snapshotKey(ticket.key), snapshot);
  client.setQueryData(modelCatalogKey(ticket.key), {
    models: [snapshot.agent.model],
    runnable: ['fixture/fixture'],
    availability: 'available',
    workspace: { path: null, branch: null },
  });
  client.setQueryData(ticketLinksOptions(ticket).queryKey, {
    ticketId: ticket.key,
    identity: null,
    jira: { state: 'available', url: `https://example.atlassian.net/browse/${ticket.key}` },
    github: { state: 'unavailable', reason: 'No repository' },
    repository: { state: 'unavailable', reason: 'No repository' },
  });
  client.setQueryData(issueOptions(ticket.key).queryKey, {
    key: ticket.key,
    summary: ticket.summary,
    status: 'In Progress',
    statusCategory: 'indeterminate',
    type: 'Story',
    priority: 'Medium',
    updated: '2026-10-16T12:00:00.000Z',
    viewer: 'owner',
    description: '',
    descriptionEditable: false,
    labels: [],
    subtasks: [],
    comments: [],
  });
};

// Snapshots stream nowhere here.
class QuietSource extends EventTarget {
  readyState = 1;
  close() {}
}

Object.assign(window, {
  EventSource: QuietSource,
  release,
  releaseDashboard,
  remap: (bindings: Keybindings) => setKeybindings(bindings),
});

// `?vim` turns Vim mode on; `remap` takes keys as the owner's saved bindings do.
if (params.has('vim')) setVimMode(true);

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
document.head.append(viewport);

// `?keys` mounts the app's shortcut and leader keys, as the real root does.
const root = createRootRoute({
  component: () => (
    <>
      {params.has('keys') && (
        <>
          <AppKeys />
          <CommandPalette />
        </>
      )}
      <Outlet />
    </>
  ),
});

const workspace = createRoute({
  getParentRoute: () => root,
  id: '_workspace',
  component: App,
  validateSearch: DashboardSearchSchema,
});

const routes = ['/development/$key', '/chat/$key'].map((path) =>
  createRoute({ getParentRoute: () => workspace, path }),
);

const router = createRouter({
  routeTree: root.addChildren([workspace.addChildren(routes)]),
  history: createMemoryHistory({
    initialEntries: [chat ? `/chat/${ticket.key}` : `/development/${ticket.key}`],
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
