import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import './assets/git.css';

import type { GraphVariant } from './graph-variant';
import { GraphRows } from './GraphRows';

const variant: GraphVariant =
  new URLSearchParams(location.search).get('variant') === 'table' ? 'table' : 'panel';

const client = new QueryClient();

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <main style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
        <GraphRows
          target={{ folder: '/repo' }}
          filters={{ scope: 'all' }}
          variant={variant}
          label="History"
          onOpen={() => {}}
        />
      </main>
    </QueryClientProvider>
  </PreferencesProvider>,
);
