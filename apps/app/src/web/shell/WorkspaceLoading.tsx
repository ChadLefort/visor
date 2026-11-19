import { SentinelMark } from '@visor/ui/SentinelMark';
import { StartupLoading } from '@visor/ui/ui';
import { type FC, useSyncExternalStore } from 'react';

import { NavigationSidebar } from '@/web/dashboard/resize/NavigationSidebar';
import { switchedHere } from '@/web/pwa/launch-protocol';
import { useDashboardView } from '@/web/router/workspace-state';

import { ListsSkeleton } from './SidebarLists';
import { holdDockedSidebar, holdWorkspaceMain } from './workspace-elements';

const unchanging = () => () => {};

// The server can't tell a switch from a launch, so the first render is the launch's.
const useSwitchedHere = () => useSyncExternalStore(unchanging, switchedHere, () => false);

/**
 * The workspace while it loads. A launch shows Sentinel. A switch from another instance draws the
 * workspace's rail, this view's lists as they last showed and an empty top bar, so the page fills
 * in where it already stands rather than flashing a splash. It asks the server nothing: a request
 * refused before the switch has signed in would read as signed out.
 */
export const WorkspaceLoading: FC<{ label: string }> = ({ label }) => {
  const switched = useSwitchedHere();
  const [view] = useDashboardView();

  if (!switched) return <StartupLoading label={label} />;

  return (
    <div className="app-shell" data-app-shell>
      <span className="sr-only" role="status">
        {label}
      </span>
      <NavigationSidebar className="desktop-ticket-sidebar" ref={holdDockedSidebar}>
        <aside className="sidebar">
          <div className="sidebar-rail">
            <div className="sidebar-heading">
              <span className="brand">
                <span className="brand-icon">
                  <SentinelMark />
                </span>
              </span>
            </div>
          </div>
          <div className="sidebar-work-list">
            <div className="sidebar-instance" />
            <div className="sidebar-route-content">
              <ListsSkeleton view={view} />
            </div>
          </div>
        </aside>
      </NavigationSidebar>
      <div className="workspace-main" ref={holdWorkspaceMain}>
        <header className="topbar" />
        <main id="main-content" className="main-content" />
      </div>
    </div>
  );
};
