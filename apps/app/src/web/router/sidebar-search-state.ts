import { useRememberedFilter, useRememberedState } from './remembered-search';

type SidebarScope = 'chats' | 'work' | 'github' | 'jira' | 'bot';

export const useSidebarSearchState = (scope: SidebarScope) => {
  const [query, setQuery] = useRememberedState(`${scope}:sidebar:query`, '');
  const [filter, setFilter] = useRememberedFilter(`${scope}:sidebar:filter`);

  return { query, setQuery, filter, setFilter };
};
