import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Gauge } from 'lucide-react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '~/web/shared/layout/assets/scrollbars.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { ContextBurdenList } from './ContextBurden';
import { ContextDetails, StatusDetails } from './StatusDetails';
import '../assets/statusline.css';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

// The context popover as the status line opens it, low on the page so it opens upward.
const Fixture = () => (
  <main style={{ display: 'flex', alignItems: 'flex-end', height: '100dvh', padding: 16 }}>
    <StatusDetails
      className="runtime-context"
      label="Context: 8% used"
      icon={<Gauge size={17} />}
      text="8%"
    >
      <ContextDetails context={{ tokens: 36_000, window: 450_000, estimated: true }} />
      <ContextBurdenList ticketKey="chat-1" />
    </StatusDetails>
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
