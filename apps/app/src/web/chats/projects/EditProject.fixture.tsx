import { QueryClient } from '@tanstack/react-query';
import { createRootRoute, createRoute, Outlet, useLocation } from '@tanstack/react-router';

import { useDashboard } from '~/web/data/dashboard';
import { DashboardSearchSchema } from '~/web/router/search';
import { openPage } from '~/web/testing/page.fixture';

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
      {pathname === '/work' && <ProjectList dashboard={data} selected="" onSelect={() => {}} />}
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
  path: '/work',
  component: () => <p>Project home</p>,
});

const edit = createRoute({ getParentRoute: () => root, path: '/work/edit', component: Editor });
const client = new QueryClient();

await openPage(root.addChildren([home, edit]), { route: '/work', client });
