import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/types';
import { createRoot } from 'react-dom/client';

import { generalTicket } from '@/web/local-tasks/test-fixtures';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';
import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { RunHeader, RunTitle } from './RunHeader';

/** A chat GLaDOS asked for, with a long title of its own. */
export const linkedChat: Ticket = {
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

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

// The header as the desktop shows it, and the title a phone's conversation heading shows instead.
const Fixture = () => (
  <main style={{ width: 'min(900px, 100%)' }}>
    <section className="active-run" aria-label="Desktop header">
      <RunHeader ticket={linkedChat} />
    </section>
    <h2 aria-label="Phone title" style={{ width: 'min(300px, 100%)', margin: 16 }}>
      <RunTitle ticket={linkedChat} />
    </h2>
  </main>
);

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <Fixture />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
