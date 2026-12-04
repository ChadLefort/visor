import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ArtifactSummary } from '@visor/shared/chats/artifacts';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { setVimMode } from '~/web/keys/vim-preference';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { AppKeys } from '~/web/vim/LeaderKeys';

import '@visor/ui/vim/assets/vim.css';
import '~/web/assets/styles/styles.css';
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

const params = new URLSearchParams(location.search);

const PAGE = summary('redirect-page', 'Login redirect page', 'html');
const IMAGE = summary('redirect-image', 'Login redirect image', 'svg');
const NOTES = summary('redirect-notes', 'Login redirect notes', 'markdown');

const ARTIFACTS = params.has('several')
  ? [PAGE, IMAGE, NOTES]
  : [params.get('initial') === 'markdown' ? NOTES : PAGE];

const Fixture = () => {
  const initial = params.get('initial') === 'markdown' ? NOTES.id : PAGE.id;
  const [selected, setSelected] = useState({ id: initial });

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

Object.assign(window, { setVimMode });

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <AppKeys />
        <Fixture />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
