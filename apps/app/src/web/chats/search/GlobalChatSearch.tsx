import type { FC } from 'react';

import { FilterMenu } from '~/web/shared/filters/FilterMenu';
import { SidebarSearch } from '~/web/shared/SidebarSearch';

import type { useGlobalChatSearch } from './useGlobalChatSearch';
import '../assets/global-chat-search.css';

type GlobalChatSearchProps = { search: ReturnType<typeof useGlobalChatSearch> };

export const GlobalChatSearch: FC<GlobalChatSearchProps> = ({ search }) => (
  <SidebarSearch
    label="Search conversations"
    fieldLabel="Search conversations on this instance"
    placeholder="Search conversations…"
    value={search.query}
    onChange={search.setQuery}
  >
    <FilterMenu
      label={search.label}
      options={search.menu.flatMap(({ options }) => options)}
      value={search.filter}
      onChange={search.setFilter}
      iconOnly
    />
  </SidebarSearch>
);
