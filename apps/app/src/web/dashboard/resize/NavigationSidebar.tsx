import { cssVars } from '@visor/shared/appearance/css-vars';
import type { FC, ReactNode, Ref } from 'react';

import { useSidebarWidth } from '~/web/preferences/sidebar-widths';

import { SidebarResize } from './SidebarResize';

type NavigationSidebarProps = {
  className: string;
  children: ReactNode;
  inert?: boolean;
  ref?: Ref<HTMLDivElement>;
};

export const NavigationSidebar: FC<NavigationSidebarProps> = ({
  className,
  children,
  inert,
  ref,
}) => {
  const width = useSidebarWidth('navigation');

  return (
    <div
      ref={ref}
      className={`navigation-sidebar ${className}`}
      inert={inert}
      style={cssVars({ '--navigation-width': `${width}px` })}
    >
      {children}
      <SidebarResize side="navigation" />
    </div>
  );
};
