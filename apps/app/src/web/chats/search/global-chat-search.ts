import { matchesConversation } from '@visor/shared/chats/archive';
import { CONVERSATION_FILTERS, keepsConversation } from '@visor/shared/chats/chat-filters';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { Project } from '@visor/shared/projects/projects';

import { withOrchestrators } from '~/web/orchestration/fold';
import { applyFilter } from '~/web/shared/filters/filters';
import type { FilterDef } from '~/web/shared/filters/filters';

export const GLOBAL_CONVERSATION_FILTERS = Object.values(CONVERSATION_FILTERS).map(
  (filter): FilterDef<Ticket> => ({
    id: filter.id,
    label: filter.label,
    group: filter.group,
    test: (item) => keepsConversation(filter, item),
  }),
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
