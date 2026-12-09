import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import type { Ticket } from '@visor/shared/chats/ticket';
import { Maximize2, PanelRight, SquareTerminal } from 'lucide-react';
import { useState } from 'react';
import { MenuItem, Separator, Text } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/conversation/assets/layout.css';
import { SideSheet } from '~/web/dashboard/sheet/SideSheet';
import { DashboardSearchSchema } from '~/web/router/search';
import { RunTitle } from '~/web/runs/RunHeader';
import '~/web/dashboard/assets/mobile.css';
import { dashboard, generalTicket } from '@visor/shared/home/dashboard.fixture';
import { IconButton } from '@visor/ui/controls/controls';

import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { RunToolbar } from './RunToolbar';
import type { ToolbarVisibility } from './toolbar-state';

// The editor actions only show in the desktop app.
window.visorEditor = {} as NonNullable<typeof window.visorEditor>;

const client = new QueryClient({ defaultOptions: { queries: { enabled: false, retry: false } } });

const projects = Array.from({ length: 60 }, (_, index) => ({
  path: `/fixture/project-${index}`,
  name: `Project ${index} with a long name that must wrap within the phone`,
}));

client.setQueryData(SETTINGS_KEY, settingsFixture);

type ScenarioControlsProps = {
  onKindChange: (kind: Ticket['kind']) => void;
  onProjects: () => void;
  onArchived: () => void;
  narrow: boolean;
  onNarrowChange: (narrow: boolean) => void;
};

const ScenarioControls = ({
  onKindChange,
  onProjects,
  onArchived,
  narrow,
  onNarrowChange,
}: ScenarioControlsProps) => (
  <>
    <button type="button" onClick={() => onKindChange('coding')}>
      Coding
    </button>
    <button type="button" onClick={() => onKindChange('general')}>
      Local task
    </button>
    <button type="button" onClick={() => onKindChange('chat')}>
      Chat
    </button>
    <button type="button" onClick={onProjects}>
      Chat with projects
    </button>
    <button type="button" onClick={onArchived}>
      Archived
    </button>
    <button type="button" onClick={() => onNarrowChange(!narrow)}>
      {narrow ? 'Expand conversation' : 'Narrow conversation'}
    </button>
  </>
);

type LayoutActionsProps = {
  focused: boolean;
  onFocusChange: (focused: boolean) => void;
  detailsOpen: boolean;
  onDetailsChange: (open: boolean) => void;
};

const LayoutActions = ({
  focused,
  onFocusChange,
  detailsOpen,
  onDetailsChange,
}: LayoutActionsProps) => (
  <>
    <SideSheet
      side="right"
      title="Run details"
      icon={<PanelRight size={18} />}
      availableOnDesktop
      isOpen={detailsOpen}
      onOpenChange={onDetailsChange}
    >
      {() => <p>Run evidence</p>}
    </SideSheet>
    <IconButton
      label="Focus conversation"
      className="focus-toggle"
      data-toolbar-action="focus"
      aria-pressed={focused}
      onPress={() => onFocusChange(!focused)}
    >
      <Maximize2 size={18} />
    </IconButton>
  </>
);

type LayoutMenuItemsProps = LayoutActionsProps & { visible: ToolbarVisibility };

const LayoutMenuItems = ({
  focused,
  onFocusChange,
  detailsOpen,
  onDetailsChange,
  visible,
}: LayoutMenuItemsProps) => (
  <>
    {!visible.focus && (
      <MenuItem id="focus" textValue="Focus conversation" onAction={() => onFocusChange(!focused)}>
        <Maximize2 size={16} />
        <Text slot="label">Focus conversation</Text>
      </MenuItem>
    )}
    {!visible.details && (
      <MenuItem id="details" textValue="Run details" onAction={() => onDetailsChange(!detailsOpen)}>
        <PanelRight size={16} />
        <Text slot="label">Run details</Text>
      </MenuItem>
    )}
    {(!visible.focus || !visible.details) && <Separator />}
  </>
);

type FixtureConversationProps = {
  ticket: Ticket;
  hasProjects: boolean;
  archived: boolean;
  narrow: boolean;
};

const FixtureConversation = ({
  ticket,
  hasProjects,
  archived,
  narrow,
}: FixtureConversationProps) => {
  const [focused, setFocused] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);

  return (
    <section
      className="conversation-panel"
      style={{ width: narrow ? 700 : '100%', maxWidth: '100%' }}
      data-conversation-panel
    >
      <header className="panel-heading" data-panel-heading>
        <h2 className="conversation-heading-title">Conversation</h2>
        <RunToolbar
          ticket={archived ? { ...ticket, archivedAt: '2026-01-02T00:00:00.000Z' } : ticket}
          actions={
            <IconButton label="Show terminal">
              <SquareTerminal size={18} />
            </IconButton>
          }
          trailingActions={
            <LayoutActions
              focused={focused}
              onFocusChange={setFocused}
              detailsOpen={detailsOpen}
              onDetailsChange={setDetailsOpen}
            />
          }
          renderMenuActions={(visible) => (
            <LayoutMenuItems
              visible={visible}
              focused={focused}
              onFocusChange={setFocused}
              detailsOpen={detailsOpen}
              onDetailsChange={setDetailsOpen}
            />
          )}
          dashboard={{
            ...dashboard,
            // Like the server, the dashboard leaves an archived conversation out, and its own
            // ticket says it's archived.
            tickets: [],
            projects: hasProjects ? projects : undefined,
          }}
        />
      </header>
      <RunTitle ticket={ticket} />
    </section>
  );
};

const Fixture = () => {
  const [kind, setKind] = useState<Ticket['kind']>('coding');
  const [hasProjects, setHasProjects] = useState(false);
  const [archived, setArchived] = useState(false);
  const [narrow, setNarrow] = useState(false);

  const ticket: Ticket = {
    ...generalTicket,
    kind,
    source: kind === 'general' ? 'local' : 'jira',
    repository: kind === 'coding' ? '/fixture/repository' : undefined,
  };

  return (
    <div className="app-shell" style={{ display: 'block' }} data-app-shell>
      <ScenarioControls
        onKindChange={setKind}
        onProjects={() => {
          setKind('chat');
          setHasProjects(true);
        }}
        onArchived={() => setArchived(true)}
        narrow={narrow}
        onNarrowChange={setNarrow}
      />
      <FixtureConversation
        ticket={ticket}
        hasProjects={hasProjects}
        archived={archived}
        narrow={narrow}
      />
    </div>
  );
};

const router = createRouter({
  routeTree: createRootRoute({ validateSearch: DashboardSearchSchema, component: Fixture }),
  history: createMemoryHistory({ initialEntries: ['/'] }),
});

await router.load();

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
