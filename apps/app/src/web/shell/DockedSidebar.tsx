import type { FC, ReactNode } from 'react';

import { NavigationSidebar } from '@/web/dashboard/resize/NavigationSidebar';

import { useExpandedRail } from './ExpandedNavigation';
import { holdDockedSidebar } from './workspace-elements';

/** The workspace's sidebar. An expanded view covers it and carries its own rail, so it's out of reach. */
export const DockedSidebar: FC<{ children: ReactNode }> = ({ children }) => {
  const covered = Boolean(useExpandedRail());

  return (
    <NavigationSidebar className="desktop-ticket-sidebar" ref={holdDockedSidebar} inert={covered}>
      {children}
    </NavigationSidebar>
  );
};
