import type { FC } from 'react';

import { SidebarFilters, SidebarSearch } from '~/web/shared/SidebarSearch';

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
    <SidebarFilters
      label="Filter conversations"
      options={search.options}
      total={search.total}
      value={search.filter}
      onChange={search.setFilter}
    />
  </SidebarSearch>
);
