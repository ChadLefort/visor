import { Outlet } from '@tanstack/react-router';
import { cssVars } from '@visor/shared/appearance/css-vars';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { NavigationSheet } from '@visor/ui/responsive/navigation-sheet';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { lazy, Suspense, useEffect, useRef } from 'react';

import { useConversationRow } from '~/web/archive/archive';
import { HostedCodeFinder } from '~/web/code/HostedCodeFinder';
import { BulkActions } from '~/web/conversation-actions/BulkActions';
import { useOpenGit } from '~/web/git/open-git';
import { usePresence } from '~/web/notifications/usePresence';
import { useMacHost } from '~/web/phone-host/phone-host';
import { DETAILS_LIMITS, useSidebarWidth } from '~/web/preferences/sidebar-widths';
import { usePullRefresh } from '~/web/pull-refresh/usePullRefresh';
import { RoutePending } from '~/web/router/RouteStates';
import { DockedSidebar } from '~/web/shell/DockedSidebar';
import { ExpandedNavigationProvider } from '~/web/shell/ExpandedNavigation';
import { Sidebar } from '~/web/shell/Sidebar';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { SideChat } from '~/web/side-chats/SideChat';
import { preloadViews } from '~/web/views/preload';
import { useDots } from '~/web/window-dots/useDots';

import { useSidebarWidthSync } from './resize/useSidebarWidthSync';
import { SheetSwipe } from './sheet/SheetSwipe';
import { TicketSheet } from './sheet/TicketSheet';
import { useWorkspace } from './useWorkspace';
import type { WorkspaceState } from './useWorkspace';
import { ViewGate } from './ViewGate';
import { WorkspaceContent } from './WorkspaceContent';
import { WorkspaceHeader } from './WorkspaceHeader';
import { ConnectionPill } from './WorkspaceStatus';
import './assets/focus.css';

type WorkspaceMainProps = { workspace: WorkspaceState };

const WorkspaceMain = ({ workspace }: WorkspaceMainProps) => {
  const { dashboard, view, panel } = workspace;
  const jira = dashboard.data?.jira;
  const main = useRef<HTMLElement>(null);
  const pull = usePullRefresh(main);

  return (
    <main ref={main} id="main-content" className="main-content" tabIndex={-1}>
      {pull}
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

const TerminalPanel = lazy(() =>
  import('~/web/terminal/TerminalPanel').then((module) => ({ default: module.TerminalPanel })),
);

const WindowDots = lazy(() =>
  import('~/web/window-dots/WindowDots').then((module) => ({ default: module.WindowDots })),
);

type WorkspaceTerminalProps = { workspace: WorkspaceState };

const WorkspaceTerminal = ({ workspace }: WorkspaceTerminalProps) => {
  const { dashboard, codeTerminal, running, terminal, setTerminal } = workspace;

  const runningItem = useConversationRow(dashboard.data, running);

  const terminalDirectory = runningItem?.workspace ?? runningItem?.repository ?? '~';

  const browserTarget =
    running && !codeTerminal ? { key: running, browser: runningItem?.browser } : undefined;

  return (
    <Suspense fallback={null}>
      <TerminalPanel
        id={codeTerminal?.id ?? running ?? 'home'}
        directory={codeTerminal?.folder ?? terminalDirectory}
        full={terminal === 'full'}
        browserTarget={browserTarget}
        onFullChange={(full) => setTerminal(full ? 'full' : 'open')}
        onClose={() => setTerminal(undefined)}
      />
    </Suspense>
  );
};

export const Workspace = ({ canLogout }: { canLogout: boolean }) => {
  const mac = useMacHost();

  usePresence(!mac);
  useOpenGit();

  const workspace = useWorkspace();
  const detailsWidth = useSidebarWidth('details');

  useSidebarWidthSync();

  const { dashboard, view, selected, select, zen, terminal } = workspace;
  const isMobile = useIsMobile();
  const dots = useDots();

  // The fixed rail leaves the native buttons beside it, including in Code, and they stay there in
  // focus mode, where the navigation button takes the rail's corner.
  const rail = !isMobile;

  useEffect(() => {
    const start = () => {
      void preloadViews();
    };

    window.addEventListener('pointerdown', start, { once: true, passive: true });
    window.addEventListener('keydown', start, { once: true });

    return () => {
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
    };
  }, []);

  return (
    <BulkActions>
      <ExpandedNavigationProvider enabled={!isMobile} rail={rail}>
        <div
          className={`app-shell${zen ? ' zen-mode' : ''}${view === 'code' ? ' code-mode' : ''}`}
          data-terminal={terminal}
          style={cssVars({
            '--run-details-width': `${detailsWidth}px`,
            ...DETAILS_LIMITS,
          })}
          data-app-shell
        >
          {dots && !mac && view !== 'code' && (
            <Suspense fallback={null}>
              <WindowDots />
            </Suspense>
          )}
          <HostedCodeFinder />
          <SideChat />
          {isMobile && <SheetSwipe />}
          <a href="#main-content" className="skip-link">
            Skip to main content
          </a>
          {!mac && (
            <DockedSidebar>
              <Sidebar dashboard={dashboard.data} selected={selected} onSelect={select} />
            </DockedSidebar>
          )}
          <div className="workspace-main" ref={holdWorkspaceMain}>
            {!mac && <WorkspaceHeader workspace={workspace} canLogout={canLogout} />}
            {!mac && <ConnectionPill />}
            <WorkspaceMain workspace={workspace} />
            {terminal && <WorkspaceTerminal workspace={workspace} />}
          </div>
        </div>
      </ExpandedNavigationProvider>
    </BulkActions>
  );
};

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
