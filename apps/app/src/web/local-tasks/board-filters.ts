import type { BoardCard } from '@visor/shared/tasks/task-board';
import { isChat } from '@visor/shared/types';

import type { FilterDef } from '@/web/shared/filters/filters';

export const BOARD_FILTERS: FilterDef<BoardCard>[] = [
  { id: 'jira', label: 'Jira', test: (card) => card.source === 'jira' },
  {
    id: 'local',
    label: 'Local tasks',
    test: (card) => card.source === 'local' && !isChat(card),
  },
  { id: 'chat', label: 'Chats', test: (card) => isChat(card) },
];
