import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { WithRouter } from '~/web/router/test-router.fixture';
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

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

const Fixture = () => (
  <main style={{ width: 'min(900px, 100%)' }}>
    <section className="active-run" aria-label="Linked chat">
      <RunHeader ticket={linkedChat} />
    </section>
    <section className="active-run" aria-label="Workflow">
      <RunHeader ticket={workflow}>
        <button type="button">Details</button>
      </RunHeader>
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
