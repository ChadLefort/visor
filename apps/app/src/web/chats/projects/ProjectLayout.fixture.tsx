import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';
import { createStore, useStore } from 'zustand';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { setProjectOpen } from '~/web/preferences/layout';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import '~/web/shell/assets/sidebar.css';
import '~/web/runs/assets/toolbar.css';

import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';

import { ProjectList } from './ProjectList';
import { ProjectsHome } from './ProjectsHome';
import '../assets/project.css';

const asked = new URLSearchParams(location.search);

const project = { name: 'Example project', path: '/repo', color: 'blue' as const };

const chats = Array.from({ length: 3 }, (_, index) => ({
  ...generalTicket,
  kind: 'chat' as const,
  key: `chat-${index}`,
  repository: project.path,
  linkedTicket: { key: `PROJ-${index + 1}` },
  summary: `A long conversation title that should fit on one line and truncate when necessary ${index}`,
}));

// `projects=n` lists that many, the others with a chat each on the Projects page, or none with
// `bare`; `held` leaves the page loading until the test calls `releaseProjects`.
const projects = Array.from({ length: Number(asked.get('projects') ?? 1) }, (_, index) =>
  index ? { name: `Project ${index + 1}`, path: `/repo-${index + 1}` } : project,
);

const homeChats = [
  ...chats,
  ...(asked.has('bare') ? [] : projects.slice(1)).map((item) => ({
    ...generalTicket,
    kind: 'chat' as const,
    key: `chat${item.path}`,
    repository: item.path,
  })),
];

const shown = createStore(() => ({ projects: asked.has('held') ? undefined : projects }));

Object.assign(window, { releaseProjects: () => shown.setState({ projects }) });

const Home = () => (
  <ProjectsHome
    projects={useStore(shown, (state) => state.projects)}
    chats={homeChats}
    onSelect={() => {}}
  />
);

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

client.setQueryData(DASHBOARD_KEY, { ...dashboard, projects: [project], chats });
// Its chats show under its card, unless the test is about loading, where every card starts closed.
setProjectOpen(project.path, !asked.has('held'));

const root = createRootRoute({
  component: () => (
    <main>
      <Home />
      <aside className="sidebar" data-cards="compact" style={{ width: 'min(100%, 360px)' }}>
        <div className="sidebar-content">
          <ProjectList projects={[project]} chats={chats} selected="chat-0" onSelect={() => {}} />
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
