import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';
import { ResourceLinks } from '~/web/ci/ResourceLinks';
import '~/web/ci/assets/ci.css';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import '~/web/runs/assets/toolbar.css';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1';
document.head.append(viewport);

const github = {
  kind: 'url' as const,
  target: 'https://github.com/example/fixture/issues/42',
  title: 'GitHub issue',
};

const website = { kind: 'url' as const, target: 'https://example.test/preview', title: 'Preview' };
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <main style={{ padding: 16, display: 'grid', gap: 16 }}>
        <section id="github">
          <ResourceLinks ticket={{ ...generalTicket, links: [github] }} />
        </section>
        <section id="website">
          <ResourceLinks ticket={{ ...generalTicket, links: [website] }} />
        </section>
        <section id="menu">
          <ResourceLinks ticket={{ ...generalTicket, links: [github, website] }} />
        </section>
      </main>
    </QueryClientProvider>
  </PreferencesProvider>,
);
