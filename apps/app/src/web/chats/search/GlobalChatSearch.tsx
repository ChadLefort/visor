import { showsFilters } from '@visor/shared/filters/filter-choices';
import type { FC } from 'react';

import { FilterMenu } from '~/web/shared/filters/FilterMenu';
import { SidebarSearch } from '~/web/shared/SidebarSearch';

import type { useGlobalChatSearch } from './useGlobalChatSearch';
import '../assets/global-chat-search.css';

type GlobalChatSearchProps = { search: ReturnType<typeof useGlobalChatSearch> };

export const GlobalChatSearch: FC<GlobalChatSearchProps> = ({ search }) => {
  const choices = search.menu.flatMap(({ options }) => options);

  return (
    <SidebarSearch
      label="Search conversations"
      fieldLabel="Search conversations on this instance"
      placeholder="Search conversations…"
      value={search.query}
      onChange={search.setQuery}
    >
      {showsFilters(choices, search.filter) && (
        <FilterMenu
          label={search.label}
          options={choices}
          value={search.filter}
          onChange={search.setFilter}
          iconOnly
        />
      )}
    </SidebarSearch>
  );
};
