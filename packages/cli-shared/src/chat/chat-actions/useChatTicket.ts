import type { Ticket } from '@visor/shared/chats/ticket';
import { conversationsOf } from '@visor/shared/home/dashboard';

import { useConversationPart, useDashboardPart } from '../backend/live';
import { useChat } from '../screen/store';

export const useChatTicket = (key?: string) => {
  const open = useChat((state) => state.key);
  const read = useConversationPart(key, ({ ticket }) => ticket);

  const row = useDashboardPart((dashboard) =>
    conversationsOf<Ticket>(dashboard).find((item) => item.key === key),
  );

  if (!row || !read || key !== open) return row ?? read;

  return { ...row, archivedAt: read.archivedAt };
};
