import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { Message } from '@visor/shared/types';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, modelCatalogKey } from '@/web/data/query-keys';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { Button } from '@visor/ui/controls';

import { dashboard } from '@/web/local-tasks/test-fixtures';
import { DashboardSearchSchema } from '@/web/router/search';
import { SETTINGS_KEY } from '@/web/settings/data';
import { settingsFixture } from '@/web/settings/fixtures.test-utils';

import { activitySnapshot } from '../activity-data.fixture';
import { Conversation } from '../Conversation';

const base = activitySnapshot('completed', new Date().toISOString());

/** The settings and models the conversation reads, beside the dashboard. */
export const seedToolBatch = (client: QueryClient) => {
  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryData(modelCatalogKey(base.ticket.key), {
    models: [base.agent.model],
    defaultModel: base.agent.model,
  });
};

const pi = (id: string, text: string): Message => ({ id, role: 'assistant', text });

const call = (
  id: string,
  toolName: string,
  args: object,
  text: string,
  error = false,
): Message => ({
  id,
  role: 'tool',
  text,
  toolCallId: id,
  toolName,
  toolArguments: JSON.stringify(args),
  toolPhase: 'result',
  ...(error ? { error } : {}),
});

const earlier = pi(
  'earlier',
  Array.from({ length: 50 }, (_, line) => `Line ${line} of what Visor said first.`).join('\n\n'),
);

const calls = [
  call(
    'a',
    'bash',
    { command: 'mkdir -p /tmp/arcane' },
    'zsh: permission denied: /tmp/arcane',
    true,
  ),
  call(
    'b',
    'bash',
    { command: 'cd /tmp/arcane; ls -la' },
    'total 6400\nls: a.db-wal: No such file',
    true,
  ),
  call(
    'c',
    'read',
    { path: 'docker/arcane/compose.yaml', offset: 30 },
    'services:\n  image: arcane\n\n<harness>\n[info] 3 more lines in file. Use offset=32 to continue.\n</harness>',
  ),
  {
    ...call(
      'd',
      'edit',
      {
        path: 'docker/arcane/compose.yaml',
        oldText: 'level: debug',
        newText: 'days: 7\nprune: true',
      },
      'Applied.',
    ),
    toolEdit: {
      patch:
        '--- docker/arcane/compose.yaml\n+++ docker/arcane/compose.yaml\n@@ -31,3 +31,4 @@\n image: arcane\n-level: debug\n+days: 7\n+prune: true\n ports: []\n',
      line: 32,
    },
  },
  call('e', 'mcp__grafana__query_loki_logs', { query: 'failed', since: '24h' }, 'Three lines.'),
  call('f', 'bash', { command: 'cd ~/homelab && docker compose config --quiet' }, 'ok'),
];

const SCENARIOS = {
  working: { messages: [earlier, ...calls], partial: '', status: 'running' },
  replying: { messages: [earlier, ...calls], partial: 'Retention', status: 'running' },
  replied: {
    messages: [earlier, ...calls, pi('after', 'Retention is set.')],
    partial: '',
    status: 'waiting',
  },
  stopped: {
    messages: [earlier, ...calls, call('g', 'bash', { command: 'false' }, 'boom', true)],
    partial: '',
    status: 'blocked',
  },
} as const;

type Scenario = keyof typeof SCENARIOS;

/** A conversation with one run of tool calls, and a button for each state of the turn. */
export const ToolBatchFixture = () => {
  const [scenario, setScenario] = useState<Scenario>('working');
  const { messages, partial, status } = SCENARIOS[scenario];

  return (
    <main>
      <nav aria-label="Batch scenarios">
        {(Object.keys(SCENARIOS) as Scenario[]).map((value) => (
          <Button
            className="button"
            key={value}
            aria-pressed={value === scenario}
            onPress={() => setScenario(value)}
          >
            {value}
          </Button>
        ))}
      </nav>
      {/* What the app shell does on a desktop: the timeline scrolls, not the page. */}
      <style>{`
        .conversation-panel { flex: 1; min-height: 0; }
        .timeline-region { flex: 1; min-height: 0; }
        .conversation-panel .timeline-region .timeline { height: 100%; overflow-y: auto; }
      `}</style>
      <div style={{ display: 'flex', flexDirection: 'column', height: 780, overflow: 'hidden' }}>
        <Conversation
          snapshot={{
            ...base,
            messages: [...messages],
            partial,
            tools: [],
            responseActivity: undefined,
            ticket: { ...base.ticket, status, repository: '/repo' },
          }}
        />
      </div>
    </main>
  );
};

const root = document.getElementById('root');

if (root) {
  // The desktop app's bridge, so the editor button shows.
  window.visorEditor = {
    home: '/home/pi',
    origins: [],
    preferences: () => Promise.resolve({ editor: 'vscode', hosts: [] }),
    installed: () => Promise.resolve(['vscode']),
    save: (preferences) => Promise.resolve(preferences),
    open: () => Promise.resolve(),
  };

  const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

  client.setQueryData(DASHBOARD_KEY, dashboard);
  seedToolBatch(client);

  const router = createRouter({
    routeTree: createRootRoute({
      validateSearch: DashboardSearchSchema,
      component: ToolBatchFixture,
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
