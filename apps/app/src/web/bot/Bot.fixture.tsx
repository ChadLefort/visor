import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { listParam, param, searchSchema } from '@visor/ui/search-params';
import { createRoot } from 'react-dom/client';
import * as z from 'zod/mini';

import { CronsView } from '~/web/crons/CronsView';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/components.css';

import { BotLayout } from './BotLayout';
import { ConnectorSearchSchema } from './connector-search';
import { ConnectorsPanel } from './ConnectorsPanel';
import { HeartbeatPanel } from './HeartbeatPanel';
import { OverviewPanel } from './overview/OverviewPanel';
import { PersonaPanel } from './PersonaPanel';
import { VoicePanel } from './VoicePanel';

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});

const root = createRootRoute();
const workspace = createRoute({ getParentRoute: () => root, id: '_workspace' });
const bot = createRoute({ getParentRoute: () => workspace, path: 'bot', component: BotLayout });

const tabs = [
  createRoute({ getParentRoute: () => bot, path: '/', component: OverviewPanel }),
  createRoute({
    getParentRoute: () => bot,
    path: 'crons',
    validateSearch: searchSchema({
      show: listParam(z.string()),
      q: param(z.string()),
    }),
    component: CronsView,
  }),
  createRoute({ getParentRoute: () => bot, path: 'heartbeat', component: HeartbeatPanel }),
  createRoute({ getParentRoute: () => bot, path: 'persona', component: PersonaPanel }),
  createRoute({ getParentRoute: () => bot, path: 'voice', component: VoicePanel }),
  createRoute({
    getParentRoute: () => bot,
    path: 'connectors',
    validateSearch: ConnectorSearchSchema,
    component: ConnectorsPanel,
  }),
];

const router = createRouter({
  routeTree: root.addChildren([workspace.addChildren([bot.addChildren(tabs)])]),
  history: createMemoryHistory({
    initialEntries: [new URLSearchParams(location.search).get('route') ?? '/bot'],
  }),
});

const container = document.getElementById('root');

if (container) {
  createRoot(container).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
