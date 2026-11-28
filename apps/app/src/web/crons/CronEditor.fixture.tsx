import { QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { CronEditor } from './CronEditor';
import { cronModelFixture } from './CronEditorModel.fixture';

// The editor on its own, with only the styles its own imports bring, as a lazy chunk loads it.
const element = document.getElementById('root');

if (element) {
  const { cron, data, client } = cronModelFixture(false);

  client.setQueryData(DASHBOARD_KEY, data);

  const root = createRootRoute({
    component: () => <CronEditor cron={cron} onClose={() => undefined} />,
  });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });

  await router.load();

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
