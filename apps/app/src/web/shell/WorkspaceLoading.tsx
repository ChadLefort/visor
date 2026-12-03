import { StartupLoading } from '@visor/ui/feedback/ui';
import { MascotMark } from '@visor/ui/marks/MascotMark';
import { useSyncExternalStore } from 'react';
import type { FC } from 'react';

import { NavigationSidebar } from '~/web/dashboard/resize/NavigationSidebar';
import { switchedHere } from '~/web/pwa/launch-protocol';
import { useDashboardView } from '~/web/router/workspace-state';

import { ListsSkeleton } from './SidebarLists';
import { holdDockedSidebar, holdWorkspaceMain } from './workspace-elements';

const unchanging = () => () => {};

// The server can't tell a switch from a launch, so the first render is the launch's.
const useSwitchedHere = () => useSyncExternalStore(unchanging, switchedHere, () => false);

/** Must make no server requests: a request refused before a switch finishes signing in would read as signed out. */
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
                  <MascotMark />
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
