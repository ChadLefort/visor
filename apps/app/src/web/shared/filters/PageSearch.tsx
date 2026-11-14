import type { FC } from 'react';

import { SidebarSearchSlot } from '@/web/shared/sidebar-search-slot';
import { SidebarSearch } from '@/web/shared/SidebarSearch';

import './assets/page-search.css';

type PageSearchProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  onClear?: () => void;
};

/** A page's own search in its header rather than the sidebar, which ⌘F brings up. */
export const PageSearch: FC<PageSearchProps> = (props) => (
  <div className="page-search">
    <SidebarSearchSlot value={null}>
      <SidebarSearch {...props} shortcut={props.label} />
    </SidebarSearchSlot>
  </div>
);
