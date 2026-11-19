import { type CSSProperties, type FC, type ReactNode, type Ref } from 'react';

import { useSidebarWidth } from '@/web/preferences/sidebar-widths';

import { SidebarResize } from './SidebarResize';

type NavigationSidebarProps = { className: string; children: ReactNode; ref?: Ref<HTMLDivElement> };

export const NavigationSidebar: FC<NavigationSidebarProps> = ({ className, children, ref }) => {
  const width = useSidebarWidth('navigation');

  return (
    <div
      ref={ref}
      className={`navigation-sidebar ${className}`}
      style={{ '--navigation-width': `${width}px` } as CSSProperties}
    >
      {children}
      <SidebarResize side="navigation" />
    </div>
  );
};
