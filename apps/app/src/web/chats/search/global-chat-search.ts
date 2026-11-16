import { isArchived, matchesConversation } from '@visor/shared/archive';
import { conversationsOf, type Dashboard } from '@visor/shared/dashboard';
import { isChat, type Project, type Ticket } from '@visor/shared/types';

import { useArchivedMatches } from '@/web/archive/archive';
import { withOrchestrators } from '@/web/orchestration/fold';
import { useSidebarSearchState } from '@/web/router/sidebar-search-state';
import { applyFilter, countFilters, type FilterDef } from '@/web/shared/filters/filters';
import { TICKET_FILTERS } from '@/web/tickets/filters';

import { CHAT_FILTERS, PROJECT_CHAT_FILTERS } from '../filters';

const chatOnly = (filter: FilterDef<Ticket>): FilterDef<Ticket> => ({
  ...filter,
  test: (item) => isChat(item) && filter.test(item),
});

// Kinds sit with sources, so Chats and Jira shows both, while Working narrows either.
const filters = [
  { id: 'chats', label: 'Chats', group: 'Source', test: (item: Ticket) => isChat(item) },
  {
    id: 'tickets',
    label: 'Tickets',
    group: 'Source',
    test: (item: Ticket) => !isChat(item),
  },
  ...TICKET_FILTERS,
  ...CHAT_FILTERS.map(chatOnly),
  ...PROJECT_CHAT_FILTERS.map(chatOnly),
];

export const GLOBAL_CONVERSATION_FILTERS = filters.filter(
  (filter, index) => filters.findIndex((candidate) => candidate.id === filter.id) === index,
);

export const searchConversations = (
  items: readonly Ticket[],
  projects: readonly Project[],
  query: string,
) => {
  const names = new Map(projects.map((project) => [project.path, project.name]));

  return items.filter((item) => matchesConversation(item, query, (path) => names.get(path)));
};

/**
 * What the search lists of what it found: filtered as found, then each run under its
 * orchestrator, which comes in for it even when the filter alone would leave it out.
 */
export const visibleConversations = (
  found: readonly Ticket[],
  filter: readonly string[],
  open: readonly Ticket[],
) => withOrchestrators(applyFilter(GLOBAL_CONVERSATION_FILTERS, found, filter), open);

/**
 * One sidebar-owned state, retained across workspace views on this instance. Open conversations
 * are searched here; with text typed, archived ones are asked of the backend.
 */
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
