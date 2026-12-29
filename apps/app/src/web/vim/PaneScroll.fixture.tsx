import { VIM_ATTRIBUTE as VIM } from '@visor/ui/vim/dom';

import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { SIDEBAR_LIMITS } from '@visor/shared/appearance/sidebar-widths';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { useState } from 'react';
import type { CSSProperties } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { activitySnapshot } from '~/web/conversation/activity-data.fixture';
import { Conversation } from '~/web/conversation/Conversation';
import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { DETAILS_LIMITS } from '~/web/preferences/sidebar-widths';
import { DashboardSearchSchema } from '~/web/router/search';
import { EvidencePanel } from '~/web/runs/RunDetails';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import '~/web/dashboard/assets/mobile.css';

import { useVimNavigation } from './useVimNavigation';

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });
const snapshot = activitySnapshot('waiting', '2026-01-01T00:00:00Z');

snapshot.ticket = {
  ...snapshot.ticket,
  kind: 'chat',
  repository: '/fixture/project',
  workspace: undefined,
  workspaceRuntime: 'host',
};
snapshot.messages = Array.from({ length: 30 }, (_, index) => ({
  id: `message-${index}`,
  role: index % 2 ? 'assistant' : 'user',
  text: `Message ${index}\n\n${'A paragraph of fixture conversation. '.repeat(12)}`,
}));

if (new URLSearchParams(location.search).has('progress')) {
  snapshot.todos = Array.from({ length: 10 }, (_, index) => ({
    id: `todo-${index}`,
    subject: `Todo ${index}`,
    status: index ? 'pending' : 'in_progress',
  }));
  snapshot.agents = ['Scout', 'Critic'].map((name, index) => ({
    id: `agent-${index}`,
    stage: 'research',
    role: 'investigator',
    assignment: `Look into part ${index}`,
    agentName: name,
    status: 'running',
    statusLabel: 'Working',
  }));
}

client.setQueryData(DASHBOARD_KEY, dashboard);
client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });

setVimMode(true);
Object.assign(window, { setKeybindings });

const Fixture = () => {
  const [details, setDetails] = useState(true);

  useVimNavigation();

  return (
    <div
      className="app-shell"
      data-app-shell
      style={
        {
          '--run-details-width': `${SIDEBAR_LIMITS.details.default}px`,
          ...DETAILS_LIMITS,
        } as CSSProperties
      }
    >
      <aside style={{ width: 180, flexShrink: 0 }}>
        <nav {...{ [VIM.pane]: true }} {...{ [VIM.list]: true }}>
          <Button {...{ [VIM.item]: true }}>Chat one</Button>
          <Button {...{ [VIM.item]: true }}>Chat two</Button>
        </nav>
      </aside>
      <div className="workspace-main" ref={holdWorkspaceMain}>
        <header className="topbar" {...{ [VIM.pane]: true, [VIM.controls]: true }} data-topbar>
          <Button id="details-toggle" onPress={() => setDetails(!details)}>
            Toggle details
          </Button>
          <MenuTrigger>
            <Button id="menu">Menu</Button>
            <Popover>
              <Menu aria-label="Menu">
                <MenuItem>Bake</MenuItem>
                <MenuItem>Serve</MenuItem>
              </Menu>
            </Popover>
          </MenuTrigger>
        </header>
        <main id="main-content" className="main-content" tabIndex={-1}>
          <section className="active-run">
            <div className="run-workspace" data-details={details ? undefined : 'hidden'}>
              <Conversation snapshot={snapshot} controls={null} />
              <div className="desktop-run-details">
                <EvidencePanel snapshot={snapshot} />
              </div>
            </div>
          </section>
        </main>
      </div>
    </div>
  );
};

const root = createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture });

const router = createRouter({
  routeTree: root,
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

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
