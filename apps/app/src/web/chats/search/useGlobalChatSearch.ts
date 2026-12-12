import { isArchived } from '@visor/shared/chats/archive';
import {
  applyConversationFilters,
  filterMenu,
  filterOptions,
} from '@visor/shared/chats/chat-filters';
import { conversationsOf } from '@visor/shared/home/dashboard';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { ViewId } from '@visor/shared/navigation/views';

import { useArchivedMatches } from '~/web/archive/archive';
import { useSidebarSearchState } from '~/web/router/sidebar-search-state';

import {
  conversationScope,
  inView,
  searchConversations,
  visibleConversations,
} from './global-chat-search';

export const useGlobalChatSearch = (dashboard: Dashboard | undefined, view: ViewId) => {
  const scope = conversationScope(view);
  const { query, setQuery, filter, setFilter } = useSidebarSearchState(scope.id);

  const open = conversationsOf(dashboard).filter((item) => !isArchived(item));
  const items = open.filter((item) => inView(view, item));
  const projects = dashboard?.projects ?? [];
  const names = new Map(projects.map((project) => [project.path, project.name]));

  const typed = searchConversations(items, projects, query);

  const matches = (useArchivedMatches({ q: query }).data ?? []).filter((item) =>
    inView(view, item),
  );

  const options = filterOptions(scope.groups, [...items, ...matches], filter, (path) =>
    names.get(path),
  );

  return {
    scope: scope.id,
    label: scope.label,
    query,
    setQuery,
    filter,
    setFilter,
    visible: visibleConversations(options, typed, filter, open),
    archived: applyConversationFilters(options, matches, filter),
    projects,
    menu: filterMenu(options, [...typed, ...matches], filter),
    active: Boolean(query.trim() || filter.length),
    loading: dashboard === undefined,
  };
};
