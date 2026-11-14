import { useRememberedFilter, useRememberedState } from './remembered-search';

// Each scope filters a different dataset, so each keeps its own search.
type SidebarScope = 'conversations' | 'github' | 'jira' | 'bot';

export const useSidebarSearchState = (scope: SidebarScope) => {
  const [query, setQuery] = useRememberedState(`${scope}:sidebar:query`, '');
  const [filter, setFilter] = useRememberedFilter(`${scope}:sidebar:filter`);

  return { query, setQuery, filter, setFilter };
};
