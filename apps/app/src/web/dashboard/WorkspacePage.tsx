import { Outlet, useRouter } from '@tanstack/react-router';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/feedback/ErrorNotice';
import { NavigationSheet } from '@visor/ui/responsive/navigation-sheet';
import { Suspense, use } from 'react';

import { useCodeEverywhere } from '~/web/code/hooks';
import { usePresence } from '~/web/notifications/usePresence';
import { PaneContext } from '~/web/panes/window/pane-window';
import { usePaneScroll } from '~/web/panes/window/usePaneScroll';
import { useMacHost } from '~/web/phone-host/phone-host';
import { usePullRefresh } from '~/web/pull-refresh/usePullRefresh';
import { RoutePending } from '~/web/router/RouteStates';
import { useFollowItem, useLeaveZen } from '~/web/router/workspace-state';

import { TicketSheet } from './sheet/TicketSheet';
import { usePage } from './usePage';
import type { Page } from './usePage';
import { ViewGate } from './ViewGate';
import { WorkspaceContent } from './WorkspaceContent';
import type { TicketsSheet } from './WorkspaceContent';

type CodeNavigationProps = { page: Page; tickets: TicketsSheet };

const CodeNavigation = ({ page, tickets }: CodeNavigationProps) => (
  <TicketSheet
    dashboard={page.dashboard.data}
    selected={page.selected}
    onSelect={page.select}
    zen
    isOpen={tickets.open}
    onOpenChange={tickets.setOpen}
  />
);

export const WorkspacePage = ({ tickets }: { tickets: TicketsSheet }) => {
  const page = usePage();
  const { dashboard, view, panel } = page;
  const pane = use(PaneContext);
  const current = pane?.current ?? true;
  const mac = useMacHost();
  const jira = dashboard.data?.jira;
  const main = usePaneScroll(useRouter());
  const pull = usePullRefresh(main);

  useFollowItem(page.requestedKey, page.moved);
  useLeaveZen(page.leftZen);
  useCodeEverywhere();
  usePresence(!mac, pane?.id ?? '');

  const sheet = { open: current && tickets.open, setOpen: tickets.setOpen };

  return (
    <main
      ref={main}
      id={current ? 'main-content' : undefined}
      role={current ? undefined : 'region'}
      className="main-content"
      tabIndex={-1}
    >
      {pull}
      {/* oxlint-disable-next-line visor/comments -- the connection notice already covers this */}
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
            value={view === 'code' && <CodeNavigation page={page} tickets={sheet} />}
          >
            <Suspense fallback={<RoutePending />}>
              <Outlet />
            </Suspense>
          </NavigationSheet.Provider>
        )}
        {!panel && (
          <Suspense fallback={null}>
            <WorkspaceContent page={page} tickets={sheet} />
          </Suspense>
        )}
      </ViewGate>
    </main>
  );
};
