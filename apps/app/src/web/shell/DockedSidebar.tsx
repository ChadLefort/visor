import type { FC, ReactNode } from 'react';

import { NavigationSidebar } from '@/web/dashboard/resize/NavigationSidebar';

import { useExpandedRail } from './ExpandedNavigation';
import { holdDockedSidebar } from './workspace-elements';

export const DockedSidebar: FC<{ children: ReactNode }> = ({ children }) => {
  const covered = Boolean(useExpandedRail());

  return (
    <NavigationSidebar className="desktop-ticket-sidebar" ref={holdDockedSidebar} inert={covered}>
      {children}
    </NavigationSidebar>
  );
};
