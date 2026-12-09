import { matchesConversation } from '@visor/shared/chats/archive';
import { isChat } from '@visor/shared/chats/ticket';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Project } from '@visor/shared/projects/projects';

import { withOrchestrators } from '~/web/orchestration/fold';
import { applyFilter } from '~/web/shared/filters/filters';
import type { FilterDef } from '~/web/shared/filters/filters';
import { TICKET_FILTERS } from '~/web/tickets/filters';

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

export const visibleConversations = (
  found: readonly Ticket[],
  filter: readonly string[],
  open: readonly Ticket[],
) => withOrchestrators(applyFilter(GLOBAL_CONVERSATION_FILTERS, found, filter), open);
