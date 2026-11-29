import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SSE_EVENTS } from '@visor/shared/transport';
import { createRoot } from 'react-dom/client';
import * as z from 'zod/mini';

import { useEventStream } from '~/web/data/event-stream';
import { controlledTabsKey, snapshotKey } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import { ConnectedTab } from './ConnectedTab';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const root = document.getElementById('root');
const key = 'chat:fixture';
const snapshot = z.unknown();

// The conversation's stream, wired the way the workspace wires it.
const Heading = () => {
  useEventStream(
    `/api/tickets/${encodeURIComponent(key)}/events`,
    SSE_EVENTS.snapshot,
    snapshotKey(key),
    snapshot,
    'messages',
    [{ event: SSE_EVENTS.controlChanged, key: controlledTabsKey(key) }],
  );

  return <ConnectedTab conversationKey={key} />;
};

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <Heading />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
