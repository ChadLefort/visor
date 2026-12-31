import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import type { ConversationTodo } from '@visor/shared/todos/todos';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { planningKey } from '~/web/planning/queries';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { WithRouter } from '~/web/router/test-router.fixture';
import { useVimNavigation } from '~/web/vim/useVimNavigation';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { RunHeader } from './RunHeader';

const linkedChat: Ticket = {
  ...generalTicket,
  key: 'chat-release',
  kind: 'chat',
  summary: 'Draft the release notes for this week',
  linkedFrom: {
    instance: { url: 'https://glados.example.test', name: 'GLaDOS' },
    chat: {
      key: 'chat-audit',
      summary: 'Audit the staging migrations and tell me whether anything is pending before Friday',
      path: '/chat/chat-audit',
    },
  },
};

const workflow: Ticket = {
  ...generalTicket,
  key: 'TEST-457',
  source: 'jira',
  kind: 'coding',
  stage: 'plan',
  stages: [
    { id: 'research', name: 'Research' },
    { id: 'plan', name: 'Plan' },
    { id: 'implement', name: 'Implement' },
  ],
  summary: 'Cube dropper silently fails to reset the pressure plates since the turret 9 upgrade',
};

const checklist: Ticket = {
  ...generalTicket,
  key: 'chat-checklist',
  kind: 'chat',
  summary: 'Get the turret release ready',
};

const todos: ConversationTodo[] = [
  { id: 'pack', subject: 'Pack the cubes', status: 'in_progress' },
  { id: 'label', subject: 'Label the boxes', status: 'pending', detail: 'One label for each.' },
  { id: 'ship', subject: 'Ship them', status: 'pending' },
];

if (new URLSearchParams(location.search).has('vim')) setVimMode(true);

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(planningKey(checklist.key), {
  todos: [
    {
      id: 'todo-12345678-1234-4234-8234-123456789abc',
      title: 'Write the release notes for the turret line and send them to everyone at Aperture',
      completed: false,
    },
  ],
  events: [],
});

const Vim = () => {
  useVimNavigation();

  return null;
};

const Fixture = () => (
  <main style={{ width: 'min(900px, 100%)' }}>
    <Vim />
    <section className="active-run" aria-label="Linked chat">
      <RunHeader ticket={linkedChat} />
    </section>
    <section className="active-run" aria-label="Workflow">
      <RunHeader ticket={workflow}>
        <button type="button">Details</button>
      </RunHeader>
    </section>
    <section className="active-run" aria-label="Checklist">
      <RunHeader ticket={checklist} todos={todos} />
    </section>
  </main>
);

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <WithRouter>
          <Fixture />
        </WithRouter>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
