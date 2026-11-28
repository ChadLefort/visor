import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { AgentStatus } from '@visor/shared/conversation';
import type { Ticket } from '@visor/shared/types';
import { Button } from '@visor/ui/controls';
import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';
import { createRoot } from 'react-dom/client';

import { Composer } from '~/web/conversation/composer/Composer';
import { useComposerDraft } from '~/web/conversation/composer/useComposerDraft';
import { QuoteProvider } from '~/web/conversation/QuoteContext';
import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { setVimMode } from '~/web/keys/vim-preference';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '~/web/router/search';
import { runHeaderProps } from '~/web/runs/header-pane';

import { useVimNavigation } from './useVimNavigation';

// Fixture pages leave out tokens.css, so the touch target their rules read is set here.
document.documentElement.style.setProperty('--touch-target', '44px');

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
client.setQueryData(DASHBOARD_KEY, {
  tickets: [],
  jira: { enabled: false, baseline: false },
  capabilities: { chrome: false },
  speech: { hearing: false, speaking: false, listen: false, voice: 'glados' },
});

const ticket: Ticket = {
  key: 'chat-1',
  source: 'local',
  kind: 'chat',
  summary: 'Ship the deploy fix',
  description: '',
  conversationId: '1',
  mode: 'manual',
  status: 'waiting',
  stage: 'research',
  stages: [],
  createdAt: '',
  updatedAt: '',
  results: [],
  repository: '/project-a',
};

const agent: AgentStatus = {
  model: {
    provider: 'fixture',
    id: 'fixture',
    name: 'Fixture',
    contextWindow: 10000,
    thinkingLevels: [],
  },
  thinkingLevel: 'off',
  fast: false,
  context: { tokens: 0, window: 10000, estimated: false },
  quota: { reason: 'Fixture' },
};

window.fetch = Object.assign(
  async () => Response.json({ error: 'No live services in this fixture' }, { status: 404 }),
  { preconnect: fetch.preconnect },
);

setVimMode(true);

const FixtureComposer = () => (
  <Composer ticket={ticket} agent={agent} draft={useComposerDraft(ticket)} />
);

// A project chat as the workspace lays it out: the top bar, then in main-content the run's header
// with its Jira and pull request chips, the Conversation toolbar row, the transcript and the composer.
const Fixture = () => {
  useVimNavigation();

  return (
    <QueryClientProvider client={client}>
      <div style={{ display: 'flex', flexDirection: 'column', height: 860 }}>
        <header
          id="topbar"
          {...{ [VIM.pane]: true, [VIM.controls]: true }}
          style={{ display: 'flex' }}
        >
          <strong>Projects</strong>
          <Button>Notifications</Button>
        </header>
        <main id="main-content" tabIndex={-1} style={{ flex: 1, padding: 16 }}>
          <section className="active-run">
            <header {...runHeaderProps} style={{ display: 'flex' }}>
              <h1>Ship the deploy fix</h1>
              <nav aria-label="Ticket links" style={{ display: 'flex' }}>
                <a href="#jira">PROJ-5283</a>
                <Button>Ready to Release</Button>
                <a href="#pull">bookshop#1326</a>
                <Button>Merged</Button>
                <Button>Checks</Button>
              </nav>
            </header>
            <section
              className="conversation-panel"
              style={{ marginTop: 24 }}
              data-conversation-panel
            >
              <div {...runHeaderProps} style={{ display: 'flex' }}>
                <h2>Conversation</h2>
                <Button>Details</Button>
                <Button>Diff</Button>
              </div>
              <div {...{ [VIM.pane]: true }}>
                <div
                  id="timeline"
                  {...{ [VIM.scroll]: true }}
                  role="region"
                  aria-label="Conversation messages"
                  tabIndex={0}
                  style={{ height: 300, overflowY: 'auto' }}
                >
                  <p style={{ height: 900 }}>Messages</p>
                </div>
              </div>
              <QuoteProvider>
                <FixtureComposer />
              </QuoteProvider>
            </section>
          </section>
        </main>
      </div>
    </QueryClientProvider>
  );
};

const rootRoute = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });
const index = createRoute({ getParentRoute: () => rootRoute, path: '/' });

const router = createRouter({
  routeTree: rootRoute.addChildren([index]),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

const root = document.getElementById('root');

if (root)
  createRoot(root).render(
    <PreferencesProvider>
      <RouterProvider router={router} />
    </PreferencesProvider>,
  );
