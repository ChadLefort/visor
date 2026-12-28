import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ArtifactKind } from '@visor/shared/chats/artifacts';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { ArtifactsProvider } from './ArtifactsContext';
import { InlineArtifact } from './InlineArtifact';

const params = new URLSearchParams(location.search);
const id = params.get('id') ?? '';
const kind: ArtifactKind = params.get('kind') === 'svg' ? 'svg' : 'html';
const version = Number(params.get('version') ?? 1);
const count = Number(params.get('count') ?? 1);
const ids = Array.from({ length: count }, (_, index) => (index ? `${id}-${index}` : id));
const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={new QueryClient()}>
        <ArtifactsProvider
          ticketKey="TEST-428"
          artifacts={ids.map((each) => ({
            id: each,
            title: 'Chamber usage',
            kind,
            versions: [2, 1],
            updatedAt: '2026-11-17T00:00:00.000Z',
            bytes: 120,
          }))}
        >
          <main
            style={{ width: 600, height: '100vh', overflowY: 'auto' }}
            tabIndex={0}
            aria-label="Conversation messages"
          >
            {ids.map((each) => (
              <InlineArtifact key={each} id={each} title="Chamber usage" version={version} />
            ))}
          </main>
        </ArtifactsProvider>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
