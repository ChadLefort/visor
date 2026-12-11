import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { setProjectOpen } from '~/web/preferences/layout';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/shell/assets/sidebar.css';
import '~/web/runs/assets/toolbar.css';

import { dashboard, generalTicket, withSections } from '@visor/shared/home/dashboard.fixture';

import { ProjectList } from './ProjectList';
import { ProjectsHome } from './ProjectsHome';
import '../assets/project.css';

const project = { name: 'Example project', path: '/repo', color: 'blue' as const };

const chats = Array.from({ length: 3 }, (_, index) => ({
  ...generalTicket,
  kind: 'chat' as const,
  key: `chat-${index}`,
  repository: project.path,
  linkedTicket: { key: `PROJ-${index + 1}` },
  summary: `A long conversation title that should fit on one line and truncate when necessary ${index}`,
}));

const data = withSections({ ...dashboard, projects: [project], chats });
const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(DASHBOARD_KEY, data);
setProjectOpen(project.path, true);

const root = createRootRoute({
  component: () => (
    <main>
      <ProjectsHome dashboard={data} onSelect={() => {}} />
      <aside className="sidebar" data-cards="compact" style={{ width: 'min(100%, 360px)' }}>
        <div className="sidebar-content">
          <ProjectList dashboard={data} selected="chat-0" onSelect={() => {}} />
        </div>
      </aside>
    </main>
  ),
});

const router = createRouter({
  routeTree: root,
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();
createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </PreferencesProvider>,
);
