import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { dashboard, generalTicket, withSections } from '@visor/shared/home/dashboard.fixture';
import { runShortcut } from '@visor/ui/commands/registry';
import { Button, Dialog, DialogTrigger, Modal } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { DASHBOARD_KEY, SESSION_KEY } from '~/web/data/query-keys';
import { useConversationSeen } from '~/web/notifications/useConversationSeen';
import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { rexSessionsOptions } from '~/web/rex/sessions/sessions';
import { DashboardSearchSchema } from '~/web/router/search';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { useScrollActivity } from '~/web/shared/layout/useScrollActivity';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { VimKeys } from '~/web/vim/VimKeys.fixture';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { paneShellsOptions } from './terminal/pane-shells';
import { PaneTabs } from './window/load-stage';
import { NewPaneButton } from './window/NewPaneButton';
import { useTabbed, useTiled } from './window/pane-window';
import { PaneArea } from './window/PaneArea';
import { WindowRouter } from './window/WindowRouter';

const page = (title: string) => () => (
  <section aria-label={title}>
    <h1>{title}</h1>
    <div data-vim-pane="page-actions">
      <button type="button">Refresh {title}</button>
    </div>
    <input aria-label={`${title} draft`} />
  </section>
);

const WORDS = 'one two three four five six seven eight nine ten eleven twelve thirteen fourteen';

// oxlint-disable-next-line visor/comments -- lines that wrap at a pane's width, so a narrower page is a taller one
const Reader = () => (
  <section aria-label="Calendar">
    <h1>Calendar</h1>
    <input aria-label="Calendar draft" />
    <div data-testid="reader" style={{ height: 500, overflow: 'auto' }}>
      {Array.from({ length: 200 }, (_, line) => (
        <p key={line} data-line={line}>
          {line} {WORDS} {WORDS} {WORDS}
        </p>
      ))}
    </div>
    <DialogTrigger>
      <Button>Edit</Button>
      <Modal>
        <Dialog aria-label="Edit">
          <input aria-label="Edit title" />
        </Dialog>
      </Modal>
    </DialogTrigger>
  </section>
);

const Finished = () => {
  const seen = useConversationSeen({
    ticket: {
      ...generalTicket,
      key: 'chat-done',
      completion: { id: 'done', at: '2026-01-01T00:00:00Z' },
    },
  });

  return (
    <section ref={seen} aria-label="Usage">
      <h1>Usage</h1>
      <div data-conversation-panel>Done.</div>
    </section>
  );
};

const Shell = () => {
  const tiled = useTiled();
  const tabbed = useTabbed();

  useScrollActivity();

  return (
    <div className="app-shell" data-tiled={tiled || undefined}>
      <VimKeys />
      <aside aria-label="Sidebar" style={{ width: 160, padding: 16 }}>
        <nav aria-label="Workspace views">
          <Link to="/todos">Todos</Link> <Link to="/jira">Jira</Link>{' '}
          <Link to="/calendar">Calendar</Link> <Link to="/usage">Usage</Link>{' '}
          <Link to="/chat/$key" params={{ key: 'chat-a' }}>
            First chat
          </Link>{' '}
          <Link to="/settings">Settings</Link>
        </nav>
      </aside>
      <div className="workspace-main" ref={holdWorkspaceMain}>
        <header className="topbar">
          <div className="breadcrumbs">{tabbed && <PaneTabs />}</div>
          <NewPaneButton />
        </header>
        <PaneArea tickets={{ open: false, setOpen: () => {} }} />
      </div>
    </div>
  );
};

const element = document.getElementById('root');

if (element) {
  const client = new QueryClient({
    defaultOptions: { queries: { enabled: false, retry: false, refetchOnWindowFocus: false } },
  });

  client.setQueryData(DASHBOARD_KEY, withSections({ ...dashboard, chats: [], tickets: [] }));
  client.setQueryData(SESSION_KEY, { authenticated: true, owner: { id: 'owner' } });
  client.setQueryData(SETTINGS_KEY, settingsFixture);
  client.setQueryDefaults(rexSessionsOptions.queryKey, { enabled: true });
  client.setQueryDefaults(paneShellsOptions.queryKey, { enabled: true });

  document.addEventListener('keydown', (event) => {
    if (!event.defaultPrevented && runShortcut(event)) event.preventDefault();
  });

  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()({
    component: () => (
      <WindowRouter>
        <Outlet />
      </WindowRouter>
    ),
  });

  const workspace = createRoute({
    getParentRoute: () => root,
    id: '_workspace',
    component: Shell,
    validateSearch: DashboardSearchSchema,
  });

  const router = createRouter({
    context: { queryClient: client },
    routeTree: root.addChildren([
      workspace.addChildren([
        createRoute({
          getParentRoute: () => workspace,
          path: '/todos',
          component: page('Todos'),
        }),
        createRoute({ getParentRoute: () => workspace, path: '/jira', component: page('Jira') }),
        createRoute({ getParentRoute: () => workspace, path: '/calendar', component: Reader }),
        createRoute({ getParentRoute: () => workspace, path: '/usage', component: Finished }),
        createRoute({ getParentRoute: () => workspace, path: '/chat/$key' }),
      ]),
      createRoute({
        getParentRoute: () => root,
        path: '/settings',
        loader: () =>
          new Promise((resolve) => {
            setTimeout(resolve, 150);
          }),
        component: () => <h1>Settings</h1>,
      }),
    ]),
  });

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
