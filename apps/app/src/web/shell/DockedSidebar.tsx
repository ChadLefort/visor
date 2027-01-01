import { useCallback, useState } from 'react';
import type { FC, ReactNode } from 'react';

import { NavigationSidebar } from '~/web/dashboard/resize/NavigationSidebar';
import { SidebarPeek } from '~/web/peek/SidebarPeek';

import { useExpandedRail } from './ExpandedNavigation';
import { holdDockedSidebar } from './workspace-elements';

type DockedSidebarProps = { onSelect: (key: string) => void; children: ReactNode };

export const DockedSidebar: FC<DockedSidebarProps> = ({ onSelect, children }) => {
  const covered = Boolean(useExpandedRail());
  const [sidebar, setSidebar] = useState<HTMLElement | null>(null);

  const hold = useCallback((element: HTMLDivElement | null) => {
    setSidebar(element);

    return holdDockedSidebar(element);
  }, []);

  return (
    <>
      <NavigationSidebar className="desktop-ticket-sidebar" ref={hold} inert={covered}>
        {children}
      </NavigationSidebar>
      <SidebarPeek sidebar={covered ? null : sidebar} onSelect={onSelect} />
    </>
  );
};
