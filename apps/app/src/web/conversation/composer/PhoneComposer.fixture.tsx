import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { providerUsageSnapshot } from '@visor/shared/models/provider-usage';
import type { ProviderUsageSnapshot } from '@visor/shared/models/provider-usage';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { toast } from '@visor/ui/toasts/toast';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { unseenChats } from '~/web/chats/unseen-chats';
import { TicketSheet } from '~/web/dashboard/sheet/TicketSheet';
import { DASHBOARD_KEY, modelCatalogKey, SESSION_KEY } from '~/web/data/query-keys';
import { useFrameInsets } from '~/web/instances/useFrameInsets';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { DashboardSearchSchema } from '~/web/router/search';
import { RunTitle } from '~/web/runs/RunHeader';
import { useToastInset } from '~/web/shared/layout/useToastInset';
import { useVisualViewport } from '~/web/shared/layout/useVisualViewport';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { cachedNeedsSources, seedNeeds } from '~/web/tickets/needs-backend.fixture';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '@visor/ui/assets/styles/motion.css';
import '~/web/dashboard/assets/mobile.css';
import '../assets/layout.css';
import { activitySnapshot } from '../activity-data.fixture';
import { Conversation } from '../Conversation';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });

const params = new URLSearchParams(location.search);

const providerUsage: ProviderUsageSnapshot = providerUsageSnapshot({
  state: 'ready',
  providerId: 'anthropic',
  family: 'anthropic',
  label: 'Provider account limits',
  observedAt: '2026-01-01T00:00:00.000Z',
  cacheAgeMs: 0,
  stale: false,
  account: {
    label: 'Anthropic',
    credentialSource: 'pi-oauth',
    status: 'success',
    observedAt: '2026-01-01T00:00:00.000Z',
    cacheAgeMs: 0,
    stale: false,
    limits: [
      {
        label: '5-hour limit',
        kind: 'window',
        percentage: 38,
        percentageMeaning: 'used',
        resetLabel: null,
        resetAt: null,
      },
      {
        label: 'Weekly limit',
        kind: 'window',
        percentage: 87,
        percentageMeaning: 'used',
        resetLabel: null,
        resetAt: null,
      },
    ],
  },
});

const idle = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

const base = params.has('usage')
  ? {
      ...idle,
      agent: {
        ...idle.agent,
        model: { ...idle.agent.model, provider: 'anthropic' },
        providerUsage,
      },
    }
  : idle;

const catalog = {
  models: [base.agent.model],
  ...(params.has('unavailable') ? { runnable: [] } : {}),
  workspace: { path: null, branch: null },
};

client.setQueryData(modelCatalogKey('available'), catalog);
client.setQueryData(modelCatalogKey('phone-chat'), catalog);

if (params.has('catalog-error')) {
  client
    .getQueryCache()
    .find({ queryKey: modelCatalogKey('phone-chat') })
    ?.setState({ status: 'error', error: new Error('The fixture refused it.'), errorUpdatedAt: 1 });
}

const ticket = {
  ...base.ticket,
  key: 'phone-chat',
  kind: 'chat' as const,
  summary: 'Plan the release',
  ...(params.has('failure') && {
    failure: {
      message:
        '400: messages.204.content.1.image.source.base64.data: At least one of the image dimensions exceed max allowed size for many-image requests: 3000 pixels',
      at: '2026-01-01T00:00:00Z',
    },
  }),
};

const chats = [
  ticket,
  { ...ticket, key: 'notes', summary: 'Draft the release notes', unseenCompletion: true as const },
  { ...ticket, key: 'retro', summary: 'Plan the retro', unseenCompletion: true as const },
  { ...ticket, key: 'seen', summary: 'Tidy the backlog' },
];

const shown = { ...dashboard, chats };

client.setQueryData(DASHBOARD_KEY, shown);
await seedNeeds(client, cachedNeedsSources(client));

const snapshot = {
  ...base,
  ticket,
  messages: Array.from({ length: params.has('long') ? 40 : 6 }, (_, index) => ({
    id: `phone-${index}`,
    role: index % 2 ? ('assistant' as const) : ('user' as const),
    text: index % 2 ? 'A reply about the release plan. '.repeat(6) : `Question ${index / 2 + 1}?`,
  })),
};

class QuietSource extends EventTarget {
  readyState = 1;
  close() {}
}

Object.assign(window, { EventSource: QuietSource });
Object.assign(window, { toast });

const Fixture = () => {
  const [navigation, setNavigation] = useState(false);

  useVisualViewport();
  useToastInset();
  useFrameInsets();

  return (
    <div className="app-shell" data-app-shell>
      <div className="workspace-main" ref={holdWorkspaceMain}>
        {!params.has('framed') && (
          <header className="topbar" data-topbar>
            Plan the release
          </header>
        )}
        <main id="main-content" className="main-content">
          <section className="active-run">
            <div className="run-workspace" data-details="hidden">
              <Conversation
                snapshot={snapshot}
                controls={null}
                title={
                  <RunTitle
                    ticket={ticket}
                    switcher={{
                      onOpen: () => setNavigation(true),
                      unseen: unseenChats(shown, ticket.key),
                    }}
                  />
                }
                navigation={
                  <TicketSheet
                    dashboard={shown}
                    selected={ticket.key}
                    onSelect={() => setNavigation(false)}
                    zen
                    isOpen={navigation}
                    onOpenChange={setNavigation}
                  />
                }
              />
            </div>
          </section>
        </main>
      </div>
      <Toasts />
    </div>
  );
};

const root = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });
const page = createRoute({ getParentRoute: () => root, path: '/chat/$key' });

const router = createRouter({
  routeTree: root.addChildren([page]),
  history: createMemoryHistory({ initialEntries: ['/chat/phone-chat'] }),
});

await router.load();

const container = document.getElementById('root');

if (container) {
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <ContextMenuProvider>
          <RouterProvider router={router} />
        </ContextMenuProvider>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
