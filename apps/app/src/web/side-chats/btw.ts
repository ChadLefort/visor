import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Ticket } from '@visor/shared/types';

import { startSideChat } from './side-chat';

/** `/btw`: a side question about this conversation, in a side chat, leaving this one alone. */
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
