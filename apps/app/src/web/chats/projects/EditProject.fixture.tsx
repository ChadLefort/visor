import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
  useLocation,
} from '@tanstack/react-router';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { useDashboard } from '~/web/data/dashboard';
import { DashboardSearchSchema } from '~/web/router/search';

import { EditProject } from './EditProject';
import { ProjectList } from './ProjectList';
import '../assets/chat.css';

const Fixture = () => {
  const { data } = useDashboard();
  const pathname = useLocation({ select: (location) => location.pathname });
  const project = data?.projects?.[0];

  if (!project) return null;

  return (
    <>
      <output hidden>{pathname}</output>
      {pathname === '/projects' && (
        <ProjectList projects={[project]} chats={[]} selected="" onSelect={() => {}} />
      )}
      <Outlet />
    </>
  );
};

const Editor = () => {
  const { data } = useDashboard();
  const project = data?.projects?.[0];

  return project ? <EditProject project={project} /> : null;
};

const root = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });

const home = createRoute({
  getParentRoute: () => root,
  path: '/projects',
  component: () => <p>Project home</p>,
});

const edit = createRoute({ getParentRoute: () => root, path: '/projects/edit', component: Editor });
const client = new QueryClient();

const router = createRouter({
  routeTree: root.addChildren([home, edit]),
  history: createMemoryHistory({ initialEntries: ['/projects'] }),
});

await router.load();

const element = document.getElementById('root');

if (element) {
  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
