import type { FC, ReactNode } from 'react';

import { SidebarSearchSlot } from '~/web/shared/sidebar-search-slot';
import { SidebarSearch } from '~/web/shared/SidebarSearch';

import './assets/page-search.css';

type PageSearchProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: (value: string) => void;
  onClear?: () => void;
  inputId?: string;
  children?: ReactNode;
};

export const PageSearch: FC<PageSearchProps> = (props) => (
  <div className="page-search">
    <SidebarSearchSlot value={null}>
      <SidebarSearch {...props} capsule shortcut={props.label} />
    </SidebarSearchSlot>
  </div>
);
