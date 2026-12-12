import { matchesConversation } from '@visor/shared/chats/archive';
import {
  applyConversationFilters,
  CHAT_FILTERS,
  WORK_FILTERS,
} from '@visor/shared/chats/chat-filters';
import type { ConversationFilter } from '@visor/shared/chats/chat-filters';
import type { Ticket } from '@visor/shared/chats/ticket';
import type { ViewId } from '@visor/shared/navigation/views';
import type { Project } from '@visor/shared/projects/projects';
import { sectionOf } from '@visor/shared/sections/sections';

import { withOrchestrators } from '~/web/orchestration/fold';

export const conversationScope = (view: ViewId) =>
  view === 'chat'
    ? ({ id: 'chats', label: 'Filter chats', groups: CHAT_FILTERS } as const)
    : ({ id: 'work', label: 'Filter work', groups: WORK_FILTERS.web } as const);

export const inView = (view: ViewId, item: Ticket) => {
  if (view === 'chat') return sectionOf(item) === 'chats';

  return view !== 'work' || sectionOf(item) !== 'chats';
};

export const searchConversations = (
  items: readonly Ticket[],
  projects: readonly Project[],
  query: string,
) => {
  const names = new Map(projects.map((project) => [project.path, project.name]));

  return items.filter((item) => matchesConversation(item, query, (path) => names.get(path)));
};

export const visibleConversations = (
  options: readonly ConversationFilter[],
  found: readonly Ticket[],
  chosen: readonly string[],
  open: readonly Ticket[],
) => withOrchestrators(applyConversationFilters(options, found, chosen), open);
