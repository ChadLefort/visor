import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/chats/ticket';

import { startSideChat } from './side-chat';

export const useBtw = (ticket: Ticket) => {
  const client = useQueryClient();

  return useMutation({
    mutationFn: (question: string) =>
      startSideChat(client, {
        content: question,
        images: [],
        mode: 'folder',
        ...(ticket.repository ? { folder: ticket.repository } : {}),
        sideOf: ticket.key,
      }),
  });
};
