import { Outlet } from '@tanstack/react-router';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { NavigationSheet } from '@visor/ui/navigation-sheet';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { type CSSProperties, Suspense, useEffect } from 'react';

import { useConversationRow } from '@/web/archive/archive';
import { HostedCodeFinder } from '@/web/code/HostedCodeFinder';
import { useOpenGit } from '@/web/git/open-git';
import { usePresence } from '@/web/notifications/usePresence';
import { DETAILS_LIMITS, useSidebarWidth } from '@/web/preferences/sidebar-widths';
import { RoutePending } from '@/web/router/RouteStates';
import { ExpandedNavigationProvider } from '@/web/shell/ExpandedNavigation';
import { Sidebar } from '@/web/shell/Sidebar';
import { holdDockedSidebar, holdWorkspaceMain } from '@/web/shell/workspace-elements';
import { SideChat } from '@/web/side-chats/SideChat';
import { TerminalPanel } from '@/web/terminal/TerminalPanel';
import { preloadViews } from '@/web/views/preload';

import { NavigationSidebar } from './resize/NavigationSidebar';
import { useSidebarWidthSync } from './resize/useSidebarWidthSync';
import { SheetSwipe } from './sheet/SheetSwipe';
import { TicketSheet } from './sheet/TicketSheet';
import { useWorkspace, type WorkspaceState } from './useWorkspace';
import { ViewGate } from './ViewGate';
import { WorkspaceContent } from './WorkspaceContent';
import { WorkspaceHeader } from './WorkspaceHeader';
import { ConnectionPill } from './WorkspaceStatus';
import './assets/focus.css';

type WorkspaceMainProps = { workspace: WorkspaceState };

const WorkspaceMain = ({ workspace }: WorkspaceMainProps) => {
  const { dashboard, view, panel } = workspace;
  const jira = dashboard.data?.jira;

  return (
    <main id="main-content" className="main-content" tabIndex={-1}>
      {/* A failed refresh over data still shown is the connection notice's to mention. */}
      {dashboard.error && !dashboard.data && (
        <ErrorNotice
          retry={() => {
            void dashboard.refetch();
          }}
        >
          {errorText(dashboard.error)}
        </ErrorNotice>
      )}
      {jira?.error && <ErrorNotice>Jira sync: {jira.error}</ErrorNotice>}
      {jira?.waiting && <ErrorNotice>Jira sync: {jira.waiting}</ErrorNotice>}
      <ViewGate view={view}>
        {panel && (
          <NavigationSheet.Provider
            value={view === 'code' && <CodeNavigation workspace={workspace} />}
          >
            <Suspense fallback={<RoutePending />}>
              <Outlet />
            </Suspense>
          </NavigationSheet.Provider>
        )}
        {!panel && (
          <Suspense fallback={null}>
            <WorkspaceContent workspace={workspace} />
          </Suspense>
        )}
      </ViewGate>
    </main>
  );
};

type WorkspaceTerminalProps = { workspace: WorkspaceState };

const WorkspaceTerminal = ({ workspace }: WorkspaceTerminalProps) => {
  const { dashboard, codeTerminal, running, terminal, setTerminal } = workspace;

  const runningItem = useConversationRow(dashboard.data, running);

  const terminalFolder = runningItem?.workspace ?? runningItem?.repository ?? '~';

  return (
    <TerminalPanel
      id={codeTerminal?.id ?? running ?? 'home'}
      folder={codeTerminal?.folder ?? terminalFolder}
      full={terminal === 'full'}
      onFullChange={(full) => setTerminal(full ? 'full' : 'open')}
      onClose={() => setTerminal(undefined)}
    />
  );
};

export const Workspace = ({ canLogout }: { canLogout: boolean }) => {
  usePresence();
  useOpenGit();

  const workspace = useWorkspace();
  const detailsWidth = useSidebarWidth('details');

  useSidebarWidthSync();

  const { dashboard, view, selected, select, zen, terminal } = workspace;
  const isMobile = useIsMobile();

  // The fixed rail leaves the native buttons beside it, including in Code, and they stay there in
  // focus mode, where the navigation button takes the rail's corner.
  const rail = !isMobile;

  // What the first view didn't need loads once it has painted, so switching never waits.
  useEffect(() => {
    void preloadViews();
  }, []);

  return (
    <ExpandedNavigationProvider enabled={!isMobile} rail={rail}>
      <div
        className={`app-shell${zen ? ' zen-mode' : ''}${view === 'code' ? ' code-mode' : ''}`}
        data-terminal={terminal}
        style={
          {
            '--run-details-width': `${detailsWidth}px`,
            ...DETAILS_LIMITS,
          } as CSSProperties
        }
        data-app-shell
      >
        <HostedCodeFinder />
        <SideChat />
        {isMobile && <SheetSwipe />}
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <NavigationSidebar className="desktop-ticket-sidebar" ref={holdDockedSidebar}>
          <Sidebar dashboard={dashboard.data} selected={selected} onSelect={select} />
        </NavigationSidebar>
        <div className="workspace-main" ref={holdWorkspaceMain}>
          <WorkspaceHeader workspace={workspace} canLogout={canLogout} />
          {/* Beside the top bar, which a phone's conversation trades for its own header. */}
          <ConnectionPill />
          <WorkspaceMain workspace={workspace} />
          {terminal && <WorkspaceTerminal workspace={workspace} />}
        </div>
      </div>
    </ExpandedNavigationProvider>
  );
};

// Code takes the whole window, so the sidebar slides in from its toolbar, on desktop too.
const CodeNavigation = ({ workspace }: { workspace: WorkspaceState }) => (
  <TicketSheet
    dashboard={workspace.dashboard.data}
    selected={workspace.selected}
    onSelect={workspace.select}
    zen
    isOpen={workspace.ticketsOpen}
    onOpenChange={workspace.setTicketsOpen}
  />
);
