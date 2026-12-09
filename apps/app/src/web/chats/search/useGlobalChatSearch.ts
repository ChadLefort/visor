import { isArchived } from '@visor/shared/chats/archive';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';

import { useArchivedMatches } from '~/web/archive/archive';
import { useSidebarSearchState } from '~/web/router/sidebar-search-state';
import { applyFilter, countFilters } from '~/web/shared/filters/filters';

import {
  GLOBAL_CONVERSATION_FILTERS,
  searchConversations,
  visibleConversations,
} from './global-chat-search';

export const useGlobalChatSearch = (dashboard: Dashboard | undefined) => {
  const { query, setQuery, filter, setFilter } = useSidebarSearchState('conversations');

  const items = conversationsOf(dashboard).filter((item) => !isArchived(item));

  const typed = searchConversations(items, dashboard?.projects ?? [], query);
  const matches = useArchivedMatches({ q: query }).data ?? [];

  const visible = visibleConversations(typed, filter, items);

  return {
    query,
    setQuery,
    filter,
    setFilter,
    visible,
    archived: applyFilter(GLOBAL_CONVERSATION_FILTERS, matches, filter),
    projects: dashboard?.projects ?? [],
    options: countFilters(GLOBAL_CONVERSATION_FILTERS, [...typed, ...matches]),
    total: typed.length + matches.length,
    active: Boolean(query.trim() || filter.length),
    loading: dashboard === undefined,
  };
};
