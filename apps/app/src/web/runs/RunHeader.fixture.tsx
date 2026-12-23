import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { WithRouter } from '~/web/router/test-router.fixture';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { RunHeader, RunTitle } from './RunHeader';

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

const ticketChat: Ticket = {
  ...generalTicket,
  key: 'chat-i18n',
  kind: 'chat',
  summary: "Let's look into this issue",
  linkedTicket: {
    key: 'AP-5457',
    summary:
      'CI i18n job silently fails to commit translations since the @formatjs/cli-lib 9 upgrade',
  },
};

const plainChat: Ticket = {
  ...generalTicket,
  key: 'chat-plain',
  kind: 'chat',
  summary: 'Quick question',
};

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

const Fixture = () => (
  <main style={{ width: 'min(900px, 100%)' }}>
    <section className="active-run" aria-label="Desktop header">
      <RunHeader ticket={linkedChat} />
    </section>
    <h2 aria-label="Phone title" style={{ width: 'min(300px, 100%)', margin: 16 }}>
      <RunTitle ticket={linkedChat} />
    </h2>
    <div className="zen-mode">
      <h2 aria-label="Focus title" style={{ width: 860, margin: 16, fontSize: 14 }}>
        <RunTitle ticket={ticketChat} />
      </h2>
      <h2 aria-label="Focus plain title" style={{ width: 600, margin: 16, fontSize: 14 }}>
        <RunTitle ticket={plainChat} />
      </h2>
    </div>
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
