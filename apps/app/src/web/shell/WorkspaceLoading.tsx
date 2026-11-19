import { StartupLoading } from '@visor/ui/ui';
import { type FC, useSyncExternalStore } from 'react';

import { NavigationSidebar } from '@/web/dashboard/resize/NavigationSidebar';
import { switchedHere } from '@/web/pwa/launch-intro';

import { Sidebar } from './Sidebar';

const unchanging = () => () => {};

// The server can't tell a switch from a launch, so the first render is the launch's.
const useSwitchedHere = () => useSyncExternalStore(unchanging, switchedHere, () => false);

/**
 * The workspace while it loads. A launch shows Sentinel. A switch from another instance draws the
 * workspace's own rail, remembered lists and top bar with nothing in them yet, so the page fills
 * in where it already stands rather than flashing a splash.
 */
export const WorkspaceLoading: FC<{ label: string }> = ({ label }) => {
  const switched = useSwitchedHere();

  if (!switched) return <StartupLoading label={label} />;

  return (
    <div className="app-shell" data-app-shell>
      <span className="sr-only" role="status">
        {label}
      </span>
      <NavigationSidebar className="desktop-ticket-sidebar">
        <Sidebar selected="" onSelect={() => undefined} />
      </NavigationSidebar>
      <div className="workspace-main">
        <header className="topbar" />
        <main id="main-content" className="main-content" />
      </div>
    </div>
  );
};
