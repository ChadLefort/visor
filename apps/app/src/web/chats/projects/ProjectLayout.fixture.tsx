import { QueryClient } from '@tanstack/react-query';
import { createRootRoute } from '@tanstack/react-router';

import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { setProjectOpen } from '~/web/preferences/layout';
import { openPage } from '~/web/testing/page.fixture';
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

await openPage(root, { client });
