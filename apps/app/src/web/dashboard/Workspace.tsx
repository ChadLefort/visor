import { cssVars } from '@visor/shared/appearance/css-vars';
import { useIsMobile } from '@visor/ui/responsive/useIsMobile';
import { lazy, Suspense, useEffect, useState } from 'react';

import { useConversationRow } from '~/web/archive/archive';
import { HostedCodeFinder } from '~/web/code/HostedCodeFinder';
import { BulkActions } from '~/web/conversation-actions/BulkActions';
import { useOpenGit } from '~/web/git/open-git';
import { PageBarSlot, PageTitleSlot } from '~/web/panels/page-bar-slot';
import { usePaneWindow, useTiled } from '~/web/panes/window/pane-window';
import { PaneArea } from '~/web/panes/window/PaneArea';
import { useMacHost } from '~/web/phone-host/phone-host';
import { DETAILS_LIMITS, useSidebarWidth } from '~/web/preferences/sidebar-widths';
import { DockedSidebar } from '~/web/shell/DockedSidebar';
import { ExpandedNavigationProvider } from '~/web/shell/ExpandedNavigation';
import { Sidebar } from '~/web/shell/Sidebar';
import { holdWorkspaceMain } from '~/web/shell/workspace-elements';
import { SideChat } from '~/web/side-chats/SideChat';
import { preloadViews } from '~/web/views/preload';

import { useSidebarWidthSync } from './resize/useSidebarWidthSync';
import { SheetSwipe } from './sheet/SheetSwipe';
import { useWorkspace } from './useWorkspace';
import type { WorkspaceState } from './useWorkspace';
import { WorkspaceHeader } from './WorkspaceHeader';
import { ConnectionPill } from './WorkspaceStatus';
import './assets/focus.css';

const TerminalPanel = lazy(() =>
  import('~/web/terminal/TerminalPanel').then((module) => ({ default: module.TerminalPanel })),
);

type WorkspaceTerminalProps = { workspace: WorkspaceState };

const useTerminalSubject = ({ codeTerminal, running }: WorkspaceState) => {
  const here = codeTerminal || running ? { codeTerminal, running } : undefined;
  const [last, setLast] = useState(here);
  const split = usePaneWindow((state) => Boolean(state.split));

  if (
    here &&
    (here.running !== last?.running || here.codeTerminal?.id !== last?.codeTerminal?.id)
  ) {
    setLast(here);
  }

  return here ?? (split ? last : undefined) ?? { codeTerminal, running };
};

const WorkspaceTerminal = ({ workspace }: WorkspaceTerminalProps) => {
  const { dashboard, terminal, setTerminal } = workspace;
  const { codeTerminal, running } = useTerminalSubject(workspace);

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

  useOpenGit();

  const workspace = useWorkspace();
  const detailsWidth = useSidebarWidth('details');

  useSidebarWidthSync();

  const { dashboard, view, selected, select, zen, terminal } = workspace;
  const { ticketsOpen, setTicketsOpen } = workspace;
  const isMobile = useIsMobile();
  const [pageBar, setPageBar] = useState<HTMLElement | null>(null);
  const [pageTitle, setPageTitle] = useState<HTMLElement | null>(null);
  const tiled = useTiled();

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
      <ExpandedNavigationProvider enabled={!isMobile}>
        <div
          className={`app-shell${zen ? ' zen-mode' : ''}${view === 'code' && !tiled ? ' code-mode' : ''}`}
          data-tiled={tiled || undefined}
          data-terminal={terminal}
          style={cssVars({
            '--run-details-width': `${detailsWidth}px`,
            ...DETAILS_LIMITS,
          })}
          data-app-shell
        >
          <HostedCodeFinder />
          <SideChat />
          {isMobile && <SheetSwipe />}
          {/* oxlint-disable-next-line react-doctor/anchor-target-exists -- the page pane's main */}
          <a href="#main-content" className="skip-link">
            Skip to main content
          </a>
          {!mac && (
            <DockedSidebar onSelect={select}>
              <Sidebar dashboard={dashboard.data} selected={selected} onSelect={select} />
            </DockedSidebar>
          )}
          <div className="workspace-main" ref={holdWorkspaceMain}>
            {!mac && (
              <WorkspaceHeader
                workspace={workspace}
                canLogout={canLogout}
                onPageBar={setPageBar}
                onPageTitle={setPageTitle}
              />
            )}
            {!mac && <ConnectionPill />}
            <PageBarSlot value={pageBar}>
              <PageTitleSlot value={pageTitle}>
                <PaneArea tickets={{ open: ticketsOpen, setOpen: setTicketsOpen }} />
              </PageTitleSlot>
            </PageBarSlot>
            {terminal && <WorkspaceTerminal workspace={workspace} />}
          </div>
        </div>
      </ExpandedNavigationProvider>
    </BulkActions>
  );
};
