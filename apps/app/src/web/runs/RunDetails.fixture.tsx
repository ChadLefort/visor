import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { Button } from '@visor/ui/controls/controls';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { snapshotOptions } from '~/web/data/snapshots';

import { EvidencePanel } from './RunDetails';
import { RunHeader } from './RunHeader';

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const options = snapshotOptions('chat-fixture');

const Fixture = () => {
  const { data } = useQuery(options);

  if (!data) return null;

  return (
    <main>
      <RunHeader ticket={data.ticket} />
      <EvidencePanel snapshot={data} />
      <Button
        onPress={() =>
          client.setQueryData(options.queryKey, {
            ...data,
            ticket: { ...data.ticket, workspace: '/repo/worktrees/change', branch: 'change' },
          })
        }
      >
        Prepare fixture worktree
      </Button>
    </main>
  );
};

const root = createRootRoute({ component: Fixture });

const router = createRouter({
  routeTree: root,
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

const element = document.getElementById('root');

if (element) {
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
        <Toasts />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
