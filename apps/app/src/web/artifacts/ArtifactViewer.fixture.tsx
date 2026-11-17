import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ArtifactSummary } from '@visor/shared/artifacts';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { ArtifactViewer } from './ArtifactViewer';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const summary = (id: string, title: string, kind: ArtifactSummary['kind']): ArtifactSummary => ({
  id,
  title,
  kind,
  versions: [1],
  updatedAt: '2026-11-17T00:00:00.000Z',
  bytes: 120,
});

const PAGE = summary('redirect-page', 'Login redirect page', 'html');

// `?several` opens the page among others, so the viewer lists them beside it.
const ARTIFACTS = new URLSearchParams(location.search).has('several')
  ? [
      PAGE,
      summary('redirect-image', 'Login redirect image', 'svg'),
      summary('redirect-notes', 'Login redirect notes', 'markdown'),
    ]
  : [PAGE];

const Fixture = () => {
  const [selected, setSelected] = useState({ id: PAGE.id });

  return (
    <ArtifactViewer
      ticketKey="TEST-428"
      artifacts={ARTIFACTS}
      selected={selected}
      onSelect={setSelected}
      onClose={() => {}}
    />
  );
};

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <Fixture />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
