import { QueryClient } from '@tanstack/react-query';
import { createRootRoute } from '@tanstack/react-router';
import type { ConversationSnapshot } from '@visor/shared/chats/conversation';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { Split } from '@visor/shared/workflow/orchestration';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { Conversation } from '~/web/conversation/Conversation';
import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY, snapshotKey } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { openPage } from '~/web/testing/page.fixture';
import { useVimNavigation } from '~/web/vim/useVimNavigation';

import { linkedView, repositoryReply } from './instances-data.fixture';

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
      <Conversation snapshot={snapshot} controls={null} />
    </main>
  );
};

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

if (search.has('linked')) {
  client.setQueryData(['link'], linkedView);
  client.setQueryData(['link', 'repository', PROJECT], repositoryReply());
}

await openPage(
  createRootRoute({
    validateSearch: DashboardSearchSchema,
    component: () => <OrchestratorFixture snapshot={snapshot} />,
  }),
  { client },
);
